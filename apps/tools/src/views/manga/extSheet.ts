// One extension: on or off, pinned, which of its languages, its own settings, its site, where it comes from. For one that
// cannot run here: why, and another that reads the same.
import { h, icon, iconButton, openSheet, pickButton, pickSheet, toast } from '../../ui/dom';
import { reorderList } from '../../ui/reorder';
import { t, formatRowDate, localDigits } from '../../i18n';
import { mangaEngine, type EnginePref, type EngineRepo, type EngineSource } from '../../manga/engine';
import { extensionsOf, hostOf, insteadOf, isOn, isPinned, orderPins, setOn, setPinned, setSourceOn, type Extension } from '../../manga/extList';
import { langTag, UNKNOWN } from '../../manga/lang';
import { adultOn } from '../../manga/policy';
import { mangaPrefs, readingLangs, setMangaPrefs } from '../../manga/prefs';
import { setPrivateSource, sourcesPrivate } from '../../manga/private';
import { passedAt } from '../../manga/siteCheck';
import { cap, face, fact, faultBlock, iso, langName, langsText, some, styles, switchRow, tellRepos, waitBlock, whyText } from './extUi';
import { forgetSite, openSite } from './sitePage';

const sourceLang = (s: EngineSource): string => { const l = langTag(s.lang); return l === UNKNOWN ? t('mangaExtMany') : langName(l, true); };
/** (A server of one's own is reached by its settings; the address it comes with is only an example.) */
const useful = (s: EngineSource): boolean => /^https?:/i.test(s.home) && !s.ownServer;

/** `whole`: with the sources that are not shown while what is for adults is off; it is switched as one. */
export function extensionSheet(e: Extension, all: readonly Extension[], repos: readonly EngineRepo[], whole: Extension = e): void {
  // (Closed with Back while a field is being written in, a browser does not say that the field was left.)
  styles(); const sh = openSheet(e.name, t('close'), { onClose: () => sh.body.querySelectorAll('.mx-input input').forEach((i) => i.dispatchEvent(new Event('change'))) }); sh.el.classList.add('mx-sheet', 'mx-ext');
  const body: HTMLElement[] = []; const repo = repos.find((r) => r.id === e.repo || r.url === e.repo);
  const facts = h('div', { class: 'mx-facts' },
    e.warning === 'safe' || !adultOn() ? null : fact('alert', t(e.warning === 'adult' ? 'mangaExtAdults' : 'mangaExtMixed')),
    e.ownServer ? null : fact('globe', cap(langsText(e.langs, { own: true, most: 6 }))),
    fact('storage', repo ? h('bdi', null, repo.name) : t('mangaRepoOne'), t('version', { v: localDigits(e.version) })));
  if (!e.supported) {
    const other = insteadOf(e, all); body.push(h('div', { class: 'mx-note' }, icon('alert'), h('span', { class: 'mx-t', dir: 'auto' }, whyText(e.why))), facts);
    if (other) sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const p = mangaPrefs(); if (!isOn(other, p.off)) setMangaPrefs({ off: setOn(p.off, other, true) }); extensionSheet(other, all, repos); } }, t('mangaExtInstead', { name: iso(other.name) })));
    sh.body.append(...body); return;
  }
  const ids = e.sources.map((s) => s.id); const settings = e.prefs ? settingsBlock(e) : null; const more = e.sources.length > 1 ? sourcesBlock(e) : null;
  const sites = [...new Map(e.sources.filter(useful).map((s) => [hostOf(s.home), s])).values()];
  const act = (ic: string, label: string, run: (ev: Event) => void, sub?: string): HTMLElement => h('button', { type: 'button', class: 'mx-line mx-act', onclick: run }, icon(ic), h('span', { class: 'mx-t' }, h('b', null, label), sub ? h('small', { dir: 'auto' }, sub) : null));
  const which = (title: string, then: (s: EngineSource) => void) => (ev: Event): void => { if (sites.length === 1) then(sites[0]); else pickSheet(title, sites.map((s) => [s.id, hostOf(s.home)] as [string, string]), '', (id) => then(sites.find((s) => s.id === id)!), t('close'), ev); };
  const site = sites.length === 1 ? hostOf(sites[0].home) : ''; const kept = h('small', { class: 'mx-passed' }); const passed = (): void => { const at = site ? passedAt(site) : undefined; kept.hidden = !at; if (at) kept.replaceChildren(icon('check'), `${t('mangaSitePassed')} · ${formatRowDate(at)}`); }; passed();
  sh.body.append(...some(
    switchRow(t('mangaExtUse'), null, isOn(e, mangaPrefs().off), (on) => { setMangaPrefs({ off: setOn(mangaPrefs().off, whole, on) }); more?.dispatchEvent(new Event('mx-again')); }, 'mx-use'),
    // (A server of one's own is nothing without its address: its settings come before all else.)
    e.ownServer ? settings : null,
    switchRow(t('mangaExtPin'), t('mangaExtPinHint'), isPinned(e, mangaPrefs().sources), (on) => { setMangaPrefs({ sources: setPinned(mangaPrefs().sources, e, on) }); }, 'mx-pin'),
    switchRow(t('mlSecret'), t('mangaExtSecretHint'), sourcesPrivate(ids), (on) => { if (!setPrivateSource(ids, on)) toast(t(on ? 'mrPrivateBrief' : 'mlFull'), 'error', 5000); }, 'mx-secret'),
    sites.length ? h('div', { class: 'mx-lines' }, act('external', t('mangaSiteOpen'), which(t('mangaSiteOpen'), (s) => void openSite(s).then(passed)), site || undefined), kept,
      act('trash', t('mangaSiteForget'), which(t('mangaSiteForget'), (s) => void forgetSite(hostOf(s.home)).then(passed)))) : null,
    more, e.ownServer ? null : settings, facts));
}

/** Its languages, or its several sites, each with a switch; long lists are folded. */
function sourcesBlock(e: Extension): HTMLElement {
  const same = new Set(e.sources.map((s) => s.name)).size === 1; const mine = readingLangs().map((l) => l.split('-')[0]); const near = (s: EngineSource): number => { const i = mine.indexOf(langTag(s.lang).split('-')[0]); return i < 0 ? 99 : i; };
  const list = [...e.sources].sort((a, b) => near(a) - near(b) || sourceLang(a).localeCompare(sourceLang(b)) || a.name.localeCompare(b.name));
  const el = h('details', { class: 'mx-fold', open: list.length <= 4 }, h('summary', null, h('span', null, t(same ? 'language' : 'mangaExtMany')), icon('chevronDown'))) as HTMLDetailsElement; const box = h('div', { class: 'mx-lines' }); el.append(box);
  const draw = (): void => { const off = mangaPrefs().off; box.replaceChildren(...list.map((s) => switchRow(same ? sourceLang(s) : s.name, same ? null : sourceLang(s), !off.includes(s.id), (on) => { setMangaPrefs({ off: setSourceOn(mangaPrefs().off, s.id, on) }); }))); };
  el.addEventListener('mx-again', draw); draw(); return el;
}

/* ---------- its own settings, whatever they are ---------- */
function settingsBlock(e: Extension): HTMLElement {
  const el = h('section', { class: 'mx-prefs' }); const box = h('div', { class: 'mx-lines' }); const mine = readingLangs().map((l) => l.split('-')[0]); const off = mangaPrefs().off;
  const have = e.sources.filter((s) => s.prefs); let at = have.find((s) => !off.includes(s.id) && mine.includes(langTag(s.lang).split('-')[0])) ?? have.find((s) => !off.includes(s.id)) ?? have[0];
  const same = new Set(have.map((s) => s.name)).size === 1;
  el.append(h('div', { class: 'mx-prefs-head' }, h('h4', null, t('settings')), have.length > 1 ? pickButton(t('settings'), have.map((s) => [s.id, same ? sourceLang(s) : s.name] as [string, string]), at.id, (id) => { at = have.find((s) => s.id === id)!; void load(); }, t('close')) : null), box);
  async function load(): Promise<void> {
    const id = at.id; box.replaceChildren(waitBlock(t('loading')));
    try { const list = await mangaEngine()!.prefs(id); if (at.id !== id) return; box.replaceChildren(...list.map((p) => prefRow(id, p, e.ownServer))); if (!list.length && have.length < 2) el.hidden = true; } catch (x) { const why = (x as { kind?: string }).kind; if (at.id === id) box.replaceChildren(faultBlock(why === 'untrusted' ? whyText(why) : t('mangaExtSetFailed'), () => void load())); }
  }
  void load(); return el;
}
function prefRow(id: string, p: EnginePref, server: boolean): HTMLElement {
  const keep = async (v: string | boolean | string[]): Promise<boolean> => { try { await mangaEngine()!.setPref(id, p.key, v); p.value = p.secret ? '' : v; if (p.secret) p.kept = !!v; if (server) tellRepos(); return true; } catch { toast(t('mangaExtNotKept'), 'error', 4000); return false; } };
  const head = h('span', { class: 'mx-t' }, h('b', { dir: 'auto' }, p.title), p.summary ? h('small', { dir: 'auto' }, p.summary) : null);
  if (p.kind === 'switch') { const row = switchRow(p.title, p.summary ?? null, p.value === true, async (on) => { if (!(await keep(on))) { const i = row.querySelector('input')!; i.checked = !on; i.toggleAttribute('checked', !on); } }); return row; }
  if (p.kind === 'list') { const b = pickButton(p.title, (p.values ?? []).map((v) => [v.value, v.label] as [string, string]), String(p.value), async (v) => { const was = String(p.value); if (!(await keep(v))) b.setValue(was); }, t('close')); return h('div', { class: 'mx-line mx-pick' }, head, b); }
  if (p.kind === 'multi') {
    const chips = h('div', { class: 'mx-chips' }); const draw = (): void => { const on = new Set(Array.isArray(p.value) ? p.value : []); chips.replaceChildren(...(p.values ?? []).map((v) => h('button', { type: 'button', class: 'chip small' + (on.has(v.value) ? ' on' : ''), 'aria-pressed': String(on.has(v.value)), dir: 'auto', onclick: async () => { const next = (p.values ?? []).map((x) => x.value).filter((x) => (x === v.value ? !on.has(x) : on.has(x))); if (await keep(next)) draw(); } }, on.has(v.value) ? icon('check') : null, v.label))); };
    draw(); return h('div', { class: 'mx-line mx-tall' }, head, chips);
  }
  // (What is typed is kept when the field is left. A secret is never shown again: only that there is one.)
  const done = h('span', { class: 'mx-done', 'aria-hidden': 'true' }, icon('check')); let was = p.secret ? '' : String(p.value ?? '');
  const input = h('input', { type: p.secret ? 'password' : 'text', dir: 'auto', value: was, placeholder: p.secret && p.kept ? '••••••••' : '', 'aria-label': p.secret && p.kept ? `${p.title} ${t('remotePassKept')}` : p.title, autocomplete: p.secret ? 'new-password' : 'off', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
  let sent: string | null = null; const kept = (): void => { input.placeholder = p.kept ? '••••••••' : ''; if (drop) drop.hidden = !p.kept; done.classList.add('in'); setTimeout(() => done.classList.remove('in'), 1600); };
  input.addEventListener('change', async () => { const v = input.value.trim(); if (v === was || v === sent) return; sent = v; if (await keep(p.secret ? input.value : v)) { was = p.secret ? '' : v; if (p.secret) input.value = ''; kept(); } else input.value = was; sent = null; });
  input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') input.blur(); });
  const eye: HTMLButtonElement | null = p.secret ? iconButton('eye', t('syncReveal'), () => { const show = input.type === 'password'; input.type = show ? 'text' : 'password'; eye!.replaceChildren(icon(show ? 'eyeOff' : 'eye')); const l = t(show ? 'syncHide' : 'syncReveal'); eye!.setAttribute('aria-label', l); eye!.title = l; }) : null;
  // (What cannot be seen cannot be emptied by hand either.)
  const drop: HTMLButtonElement | null = p.secret ? iconButton('trash', `${t('remove')} · ${p.title}`, async () => { if (await keep('')) { input.value = ''; kept(); input.focus(); } }) : null; if (drop) drop.hidden = !p.kept;
  eye?.addEventListener('pointerdown', (ev) => ev.preventDefault());
  return h('div', { class: 'mx-line mx-tall' }, head, h('div', { class: 'mx-input' }, input, done, eye, drop));
}

/* ---------- the order of the pinned ones ---------- */
export function orderSheet(pinned: readonly Extension[]): void {
  styles(); const sh = openSheet(t('mangaExtPinned'), t('close')); sh.el.classList.add('mx-sheet', 'mx-order'); let list = [...pinned];
  const ro = reorderList({ listClass: 'mx-ro', rowClass: 'mx-ro-row', moveLabel: (n) => t('homeRowMove', { name: iso(n) }), move: (key, to) => { const from = list.findIndex((e) => e.pkg === key); const [x] = list.splice(from, 1); list.splice(to, 0, x); setMangaPrefs({ sources: orderPins(mangaPrefs().sources, list) }); draw(); } });
  const draw = (): void => { ro.set(list.map((e) => ({ key: e.pkg, label: e.name, body: [face(e.name, e.icon), h('span', { class: 'mx-main' }, h('b', { dir: 'auto' }, e.name), h('small', null, langsText(e.langs)))], tail: [iconButton('close', t('remove'), () => { setMangaPrefs({ sources: setPinned(mangaPrefs().sources, e, false) }); list = list.filter((x) => x !== e); if (list.length) draw(); else sh.close(); })] }))); };
  draw(); sh.body.append(h('p', { class: 'mx-hint' }, t('mangaExtPinHint')), ro.el);
}
/** The extension with this package, as it is now. */
export const extensionOf = (sources: readonly EngineSource[], pkg: string): Extension | undefined => extensionsOf(sources.filter((s) => s.pkg === pkg))[0];
