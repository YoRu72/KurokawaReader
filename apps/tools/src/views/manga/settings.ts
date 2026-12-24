// Settings of the Manga section: what one reads in and how works are named, what is shown and what is always left out, the
// extensions, and the room it takes. The rare ones stand under «More». Each has its own words and says how it stands; the
// reader's own settings are in the reader, the two most looked for here too: whether taps turn pages, whether pages slide. (What holds for the whole app — the lock, DNS over HTTPS — is only led to.)
import { formatBytes, getLang, t } from '../../i18n';
import { nativePlatform } from '../../native';
import { linked } from '../../anilist';
import { navigate } from '../../router';
import { h, icon, iconButton, openSheet, pickButton, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { confirmSheet } from '../../ui/askFirst';
import { clearPictures, PICTURE_CAPS, picturesMax, picturesSize, setPicturesMax } from '../../manga/covers';
import { overMobile, setOverMobile } from '../../manga/fill';
import { clearQuick, mangaSizes, quickSize, worksKept, type Kinds } from '../../manga/tidy';
import { mangaEngine } from '../../manga/engine';
import { hostOf } from '../../manga/extList';
import { jobsNative } from '../../manga/jobsNative';
import { forgetWorks } from '../../manga/history';
import { langTag, UNKNOWN } from '../../manga/lang';
import { forgetOutside, outsideLibrary, ownReaders, resetReaders } from '../../manga/library';
import { adultOn, alwaysOut, hasSwitch, onPolicyChange, setAdult, setAlwaysOut, sourcesAllowed, tagsNow } from '../../manga/policy';
import { DATABASES } from '../../manga/moreVoices';
import { dataOn, mangaPrefs, readingLangs, setMangaPrefs } from '../../manga/prefs';
import { LEFT_OUT_TYPES, type LeftOutType } from '../../manga/query';
import { readerPrefs, setReaderPrefs, setTapping, tapping } from '../../manga/readerPrefs';
import { forgetKnown } from '../../manga/siteCheck';
import { findTags } from '../../manga/tagFind';
import { tagName } from '../../manga/tags';
import { downloadsLine, openDownloadOptions } from '../stagesOptions';
import { filterCss, langName } from './chosen';
import { iso, num, styles } from './ui';

const LANGS = ['ar', 'en', 'ja', 'ko', 'zh', 'zh-Hant', 'es', 'es-419', 'pt-BR', 'pt', 'fr', 'de', 'it', 'ru', 'tr', 'id', 'vi', 'th', 'pl', 'uk', 'fa', 'hi', 'ms', 'fil', 'nl', 'cs', 'hu', 'ro', 'el', 'he', 'bn', 'mn', 'my'];
const typeName = (x: LeftOutType): string => (x === 'doujinshi' ? t('mgsFanWorks') : x === 'novel' ? t('mgsNovels') : tagName(`type:${x}`, getLang()));

const text = (label: string, hint?: string | null): HTMLElement => h('span', { class: 'grow' }, h('span', { dir: 'auto' }, label), hint ? h('small', { dir: 'auto' }, hint) : null);
const switchRow = (label: string, hint: string | null, on: boolean, set: (on: boolean) => void, id = ''): HTMLElement => h('label', { class: 'row switch-row' }, text(label, hint), h('input', { type: 'checkbox', role: 'switch', checked: on, ...(id ? { 'data-set': id } : {}), onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const goRow = (ic: string, label: string, hint: string | null, run: () => void, id: string): HTMLElement => h('button', { type: 'button', class: 'row-btn', 'data-set': id, onclick: run }, icon(ic), text(label, hint), icon('chevronRight'));
/** (Its hint may begin with a size or a number, by which the browser would take an Arabic line for a Latin one: the page's direction holds.) */
const actRow = (label: string, hint: string, act: string, run: () => void, id: string, off = false): HTMLElement => h('div', { class: 'row', 'data-set': id }, h('span', { class: 'grow' }, h('span', { dir: 'auto' }, label), h('small', null, hint)), h('button', { type: 'button', class: 'btn tonal small', disabled: off, onclick: run }, act));

/** The languages, those chosen first and in their order. */
function langSheet(done: () => void): void {
  const sh = openSheet(t('mgsLangs'), t('close'), { onClose: done }); let mine = [...readingLangs()]; let more: string[] = []; let all = false; const box = h('div', { class: 'mgs-pick-langs mgs-set' }); sh.body.append(h('p', { class: 'hint' }, t('mgsLangsHint')), box);
  const save = (): void => { setMangaPrefs({ languages: mine }); draw(); };
  const line = (l: string): HTMLElement => {
    const at = mine.indexOf(l), own = langName(l, true), name = langName(l); const up = at > 0 ? iconButton('arrowUp', t('mgsLangFirst', { name }), () => { mine = [l, ...mine.filter((x) => x !== l)]; save(); }) : null;
    // (The last one stays: a reader without a language has nothing to read.)
    return h('div', { class: 'mgs-lang' }, h('label', { class: 'row switch-row grow-row' }, text(name, own !== name ? own : null), h('input', { type: 'checkbox', role: 'switch', checked: at >= 0, disabled: at >= 0 && mine.length === 1, 'data-lang': l, onchange: (e: Event) => { mine = (e.target as HTMLInputElement).checked ? [...mine, l] : mine.filter((x) => x !== l); save(); } })), up);
  };
  const draw = (): void => {
    const keep = (document.activeElement as HTMLElement | null)?.dataset?.lang; const rest = [...new Set([...LANGS, ...more])].filter((l) => !mine.includes(l)), few = all ? rest : rest.slice(0, 5);
    box.replaceChildren(...mine.map(line), h('div', { class: 'mgs-lang' }, switchRow(t('mwTagRaw'), t('mgsRawHint'), mangaPrefs().raw, (on) => setMangaPrefs({ raw: on }), 'raw')), h('h4', null, t('mfMoreLangs')), ...few.map(line), ...(few.length < rest.length ? [h('button', { type: 'button', class: 'btn text', onclick: () => { all = true; draw(); } }, t('mgsLangAll'))] : []));
    if (keep) box.querySelector<HTMLElement>(`[data-lang="${keep}"]`)?.focus();
  };
  draw(); void mangaEngine()?.sources().then((l) => { more = [...new Set(sourcesAllowed(l).map((s) => langTag(s.lang)))].filter((x) => x !== UNKNOWN && x !== 'all'); draw(); }).catch(() => undefined);
}

/** What is left out of every list. */
function outSheet(done: () => void): void {
  filterCss(); const sh = openSheet(t('mgsOut'), t('close'), { onClose: done }), box = h('div', { class: 'mgs-set' }), chips = h('div', { class: 'mgs-chips' }), found = h('div', { class: 'mgs-chips', 'aria-live': 'polite' }); const find = h('input', { type: 'search', class: 'mgs-out-find', placeholder: t('mgsOutFind'), 'aria-label': t('mgsOutFind'), dir: 'auto', autocomplete: 'off', enterkeyhint: 'search' }) as HTMLInputElement;
  const people = h('div', { class: 'mgs-out-people', hidden: true });
  const put = (id: string, out: boolean): void => { const l = alwaysOut().tags.filter((x) => x !== id); setAlwaysOut({ tags: out ? [...l, id] : l }); draw(); };
  const draw = (): void => {
    const may = new Set(tagsNow().map((x) => x.id)), l = alwaysOut().tags.filter((id) => may.has(id));
    chips.replaceChildren(...(l.length ? l.map((id) => h('button', { type: 'button', class: 'mf-chip no', 'data-id': id, 'aria-label': t('tagRemove', { name: tagName(id, getLang()) }), onclick: () => put(id, false) }, icon('minus'), h('span', { class: 'mf-n', dir: 'auto' }, tagName(id, getLang())), icon('close'))) : [h('p', { class: 'hint' }, t('mgsOutNone'))]));
    const names = alwaysOut().people ?? []; people.hidden = !names.length; people.replaceChildren(h('h4', null, t('mfPeople')), h('div', { class: 'mgs-chips' }, ...names.map((n) => h('button', { type: 'button', class: 'mf-chip no', 'aria-label': t('tagRemove', { name: n }), onclick: () => { setAlwaysOut({ people: names.filter((x) => x !== n) }); draw(); } }, icon('minus'), h('span', { class: 'mf-n', dir: 'auto' }, n), icon('close')))));
    const q = find.value.trim(); found.replaceChildren(...(q ? findTags(q, { lang: getLang(), adult: adultOn(), limit: 12 }).filter((f) => may.has(f.id) && !l.includes(f.id) && !f.id.startsWith('type:')).map((f) => h('button', { type: 'button', class: 'mf-chip', 'data-id': f.id, onclick: () => { find.value = ''; put(f.id, true); find.focus(); } }, icon('plus'), h('span', { class: 'mf-n', dir: 'auto' }, f.name), f.by ? h('small', { dir: 'auto' }, f.by) : null)) : []));
  };
  find.addEventListener('input', draw);
  box.append(h('p', { class: 'hint' }, t('mgsOutHint')), h('h4', null, t('mgsOutTypes')), ...LEFT_OUT_TYPES.map((x) => switchRow(typeName(x), null, alwaysOut().types.includes(x), (on) => { const l = alwaysOut().types.filter((y) => y !== x); setAlwaysOut({ types: on ? [...l, x] : l }); }, `out-${x}`)), h('h4', null, t('mgsOutTags')), chips, h('label', { class: 'mf-field' }, icon('search'), find), found, people);
  sh.body.append(box); draw();
}

/** The databases that are asked for what the catalogues left open, each to be switched off. */
function dataSheet(done: () => void): void {
  const sh = openSheet(t('mgsData'), t('close'), { onClose: done });
  sh.body.append(h('div', { class: 'mgs-set' }, h('p', { class: 'hint' }, t('mgsDataHint')), ...DATABASES.map((d) => switchRow(d.name, t(d.does), dataOn(d.id), (on) => { const l = mangaPrefs().dataOff.filter((x) => x !== d.id); setMangaPrefs({ dataOff: on ? l : [...l, d.id] }); }, `data-${d.id}`))));
}

/** Fills the card of the settings page; answers how to let it go. */
export function mangaSettings(box: HTMLElement): () => void {
  styles(); let more = false, room: { n: number; bytes: number } | null = null, kinds: Kinds | null = null, quick: number | null = null, works = 0, renewing = '', gone = false; const host = h('div', { class: 'mgs-set' }); box.replaceChildren(host);
  const outLine = (): string => { const o = alwaysOut(), may = new Set(tagsNow().map((x) => x.id)); const l = [...o.types.map(typeName), ...o.tags.filter((id) => may.has(id)).map((id) => tagName(id, getLang())), ...(o.people ?? [])]; return l.length ? l.slice(0, 4).map(iso).join(' · ') + (l.length > 4 ? ` +${num(l.length - 4)}` : '') : t('mgsOutNone'); };
  const measure = (): void => { works = worksKept(); void picturesSize().then((x) => { if (gone) return; room = x; draw(); }).catch(() => undefined); void quickSize().then((x) => { if (gone) return; quick = x; draw(); return mangaSizes().then((y) => { if (gone) return; kinds = y; draw(); }); }).catch(() => undefined); };
  const renew = async (): Promise<void> => {
    if (renewing) return; const say = (p: number): void => { renewing = t('mgsRenewNow', { p: num(Math.floor(p * 100)) }); draw(); }; say(0);
    const n = await import('../../manga/renewFacts').then((m) => m.renewFacts(undefined, { all: say })).catch(() => null); renewing = ''; if (n !== null) toast(t('mgsRenewed', { n: num(n) })); draw();
  };
  const forget = async (): Promise<void> => {
    if (!(await confirmSheet(t('mgsOutside'), [t('mgsOutsideAsk')], t('mgsForgetThem')))) return; const { keys, undo } = forgetOutside(); const back = await forgetWorks(keys).catch(() => null); draw(); offerUndo(t('mgsCleared'), () => { undo(); void (async () => { await back?.(); })(); draw(); });
  };
  // (Every site the extensions name, those of extensions that are hidden now too: none is named here.)
  const forgetSites = async (): Promise<void> => {
    const e = mangaEngine(); if (!e || !(await confirmSheet(t('mgsSites'), [t('mgsSitesAsk')], t('mgsClear')))) return;
    try { await e.start(); for (const site of new Set((await e.sources()).map((s) => hostOf(s.home)).filter(Boolean))) { await e.forgetSite(site); forgetKnown(site); } toast(t('mgsCleared')); } catch { toast(t('mangaExtNotKept'), 'error', 5000); }
  };
  const wipe = async (): Promise<void> => {
    const e = mangaEngine(); if (!e?.wipe || !(await confirmSheet(t('mgsWipe'), [t('mgsWipeAsk')], t('mgsReset')))) return;
    try { await e.wipe(); toast(t('mgsCleared')); } catch { toast(t('mangaExtNotKept'), 'error', 5000); }
  };
  function draw(): void {
    if (gone) return; const p = mangaPrefs(), out = outsideLibrary(), own = ownReaders(), at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-set]')?.dataset.set;
    const caps = PICTURE_CAPS.map((mb) => [String(mb), formatBytes(mb * 1024 * 1024)] as [string, string]);
    const rest = h('details', { open: more, ontoggle: (e: Event) => { more = (e.target as HTMLDetailsElement).open; } }, h('summary', null, t('more'), icon('chevronDown')),
      ...[h('div', { class: 'row', 'data-set': 'cap' }, text(t('mgsCoverRoom'), t('mgsCoverRoomHint')), pickButton(t('mgsCoverRoom'), caps, String(picturesMax() / 1024 / 1024), (v) => { void setPicturesMax(Number(v)).then(measure); draw(); }, t('close'))),
      nativePlatform() === 'desktop' ? null : switchRow(t('mgsFillMobile'), t('mgsFillMobileHint'), overMobile(), setOverMobile, 'fill')].filter((x): x is HTMLElement => !!x),
      actRow(t('mgsOutside'), t('mgsOutsideHint', { n: num(out) }), t('mgsForgetThem'), () => void forget(), 'outside', !out),
      actRow(t('mgsOwnReader'), t('mgsOwnReaderHint', { n: num(own) }), t('mgsReset'), () => { const back = resetReaders(); draw(); offerUndo(t('mgsCleared'), () => { back(); draw(); }); }, 'readers', !own),
      mangaEngine() ? actRow(t('mgsSites'), t('mgsSitesHint'), t('mgsClear'), () => void forgetSites(), 'sites') : null,
      mangaEngine()?.wipe ? actRow(t('mgsWipe'), t('mgsWipeHint'), t('mgsReset'), () => void wipe(), 'wipe') : null,
      goRow('lock', t('mgsPrivacy'), t('mgsPrivacyHint'), () => navigate('/settings/privacy'), 'privacy'));
    host.replaceChildren(...[
      goRow('globe', t('mgsLangs'), [...readingLangs(p).map((l) => iso(langName(l))), ...(p.raw ? [t('mwTagRaw')] : [])].join(' · '), () => langSheet(draw), 'langs'),
      // (Each asked before a chapter opens: views/manga/readerAsk.ts.)
      switchRow(t('mgsAskSource'), t('mgsAskHint'), p.askSource, (on) => setMangaPrefs({ askSource: on }), 'asksource'), switchRow(t('mgsAskLang'), t('mgsAskLangHint'), p.askLang, (on) => setMangaPrefs({ askLang: on }), 'asklang'), switchRow(t('mgsSeek'), t('mgsSeekHint'), p.seekOnOpen, (on) => setMangaPrefs({ seekOnOpen: on }), 'seek'),
      h('div', { class: 'row', 'data-set': 'titles' }, text(t('animeTitleLang')), pickButton(t('animeTitleLang'), [['preferred', t('mgsTitlesApp')], ['english', t('titleEnglish')], ['romaji', t('titleRomaji')], ['native', t('titleNative')]], p.titles, (v) => setMangaPrefs({ titles: v }), t('close'))),
      // (Off until he turns it on, whoever is signed in; what more there is to it only stands there then.)
      switchRow(t('mgsAl'), t('mgsAlHint'), p.tracking, (on) => { setMangaPrefs({ tracking: on }); draw(); }, 'al'),
      p.tracking ? switchRow(t('mgsAlRead'), t('mgsAlReadHint'), p.trackReading, (on) => setMangaPrefs({ trackReading: on }), 'alread') : null,
      p.tracking ? linked() ? goRow('import', t('mgsAlBring'), t('mgsAlBringHint'), () => void import('./trackSheets').then((m) => m.listSheet()), 'albring') : goRow('link', t('mwSignIn'), null, () => void import('../anilistLink').then((m) => m.anilistSignIn(draw)), 'alsign') : null,
      hasSwitch() ? switchRow(t('mgsAdult'), t('mgsAdultHint'), adultOn(), (on) => { setAdult(on); draw(); }, 'adult') : null,
      goRow('eyeOff', t('mgsOut'), outLine(), () => outSheet(draw), 'out'), goRow('puzzle', t('mgsExts'), null, () => navigate('/manga/extensions'), 'exts'), goRow('layers', t('mgsData'), DATABASES.filter((d) => dataOn(d.id)).map((d) => iso(d.name)).join(' · ') || t('mgsOutNone'), () => dataSheet(draw), 'data'), jobsNative() ? goRow('download', t('stgOptions'), downloadsLine(), () => openDownloadOptions(undefined, draw), 'dl') : null, goRow('import', t('mbkTitle'), t('mbkSetHint'), () => navigate('/manga/backup'), 'backup'),
      switchRow(t('mrTapTurn'), null, tapping(), (on) => setTapping(on, false, true), 'taps'), switchRow(t('mrSlide'), null, readerPrefs().transitions, (on) => { setReaderPrefs({ transitions: on }); }, 'slide'),
      actRow(t('mgsCovers'), (getLang() === 'ar' ? '\u200f' : '') + [room ? iso(formatBytes(room.bytes)) : '…', t('mgsCoversHint', { size: iso(formatBytes(picturesMax())) })].join(' · '), t('mgsClear'), () => void clearPictures().then(() => { toast(t('mgsCleared')); measure(); }).catch(() => undefined), 'covers', !room?.bytes),
      actRow(t('mgsQuick'), (getLang() === 'ar' ? '\u200f' : '') + [quick !== null ? iso(formatBytes(quick)) : '…', t('mgsQuickHint')].join(' · '), t('mgsClear'), () => void clearQuick().then(() => { toast(t('mgsCleared')); measure(); }).catch(() => undefined), 'quick', !quick),
      works ? h('div', { class: 'row', 'data-set': 'kept' }, text(t('mgsLibRoom'), t('mgsLibRoomHint', { c: kinds ? iso(formatBytes(kinds.covers)) : '…', d: kinds ? iso(formatBytes(kinds.library)) : '…' }))) : null,
      works ? actRow(t('mgsRenew'), renewing || t('mgsRenewHint'), t('mgsRenewGo'), () => void renew(), 'renew', !!renewing || navigator.onLine === false) : null, rest,
    ].filter((x): x is HTMLElement => !!x));
    if (at) host.querySelector<HTMLElement>(`[data-set="${at}"]`)?.focus({ preventScroll: true });
  }
  measure(); draw(); const off = onPolicyChange(draw), told = new AbortController(); for (const e of ['kt-manga-lib', 'kt-manga-prefs', 'kt-al-account']) window.addEventListener(e, () => { if (!document.querySelector('.sheet')) draw(); }, { signal: told.signal });
  return () => { gone = true; off(); told.abort(); };
}
