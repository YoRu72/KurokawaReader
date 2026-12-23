// The tab «Extensions» of the Manga section: where chapters come from. Repositories (built in, and the reader's own by
// their link), the sites that wait for the reader, and every extension: found, pinned, switched, opened. A phone shows
// the repositories on a page of their own (#/manga/extensions/repos); a computer has them beside the list.
import { h, icon, iconButton, openSheet, patchKids, toast } from '../../ui/dom';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import { offerUndo } from '../../ui/undo';
import { back, navigate } from '../../router';
import { t, formatRowDate } from '../../i18n';
import { mangaEngine, MANGA_WAITING, type EngineRepo, type EngineSource, type MangaEngine } from '../../manga/engine';
import { extensionsOf, findExtensions, groupExtensions, isOn, setOn, type Extension, type ExtGroup } from '../../manga/extList';
import { mangaPrefs, readingLangs, setMangaPrefs } from '../../manga/prefs';
import { adultOn, onPolicyChange, sourcesAllowed } from '../../manga/policy';
import { keyText, repoCounts, repoFault, repoHere, repoPlace } from '../../manga/repos';
import { addRepoSheet, mayReplace } from './addRepo';
import { cap, countExt, face, fact, faultBlock, iso, isPc, langName, langsText, langWords, num, readyEngine, repoLine, REPOS_CHANGED, some, styles, tellRepos, toggle, waitBlock, whyText, type Key } from './extUi';
import { extensionOf, extensionSheet, orderSheet } from './extSheet';
import { sitesStopped, sitesWaiting, waitingSheet } from './waitingSheet';

/** What was open and looked for stays while the app runs. */
const kept = { q: '', open: new Set<string>() };
const HOME = '/manga/extensions'; const REPOS = '/manga/extensions/repos';
type State = { engine: MangaEngine | null; sources: EngineSource[]; repos: EngineRepo[] | null; exts: Extension[]; waits: number; stopped: number; fault: boolean; busy: boolean };

/** Draws the page into `host` (a scroller of the section's). `at` «repos»: the repositories — on a phone a page of its own
 *  with its own top bar. Answers what takes it away again. */
export function render(host: HTMLElement, at?: string): () => void {
  styles(); const pc = isPc(); const onRepos = at === 'repos' && !pc; let gone = false; let wantFind = false; try { wantFind = sessionStorage.getItem('kt.mx.find') === '1'; sessionStorage.removeItem('kt.mx.find'); } catch { /* not kept */ }
  const s: State = { engine: null, sources: [], repos: null, exts: [], waits: 0, stopped: 0, fault: false, busy: true };
  const root = h('div', { class: `mx${pc ? ' pc' : ''}${onRepos ? ' repos' : ''}` });

  /* ----- the parts ----- */
  const note = h('section', { class: 'mx-card mx-intro' }, h('p', { dir: 'auto' }, t('mangaReposNote')), h('button', { type: 'button', class: 'btn primary mx-addrepo', onclick: () => addRepoSheet() }, icon('plus'), t('mangaAddRepo')));
  const wait = h('button', { type: 'button', class: 'mx-card mx-wait', hidden: true, onclick: () => waitingSheet(() => s.sources) });
  const toRepos = h('button', { type: 'button', class: 'mx-card mx-torepos', onclick: () => navigate(REPOS) });
  const repoBox = h('div', { class: 'mx-repos' });
  const find = h('input', { type: 'search', class: 'mx-q', placeholder: t('mangaExtFind'), 'aria-label': t('mangaExtFind'), value: kept.q, autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' }) as HTMLInputElement;
  const clear = iconButton('close', t('clearField'), () => { find.value = ''; search(); find.focus(); }); clear.classList.add('mx-clear');
  const list = h('div', { class: 'mx-list' });

  /* ----- extensions ----- */
  /** With those of its sources that are not shown now: switched off, it is off as a whole. */
  const whole = (e: Extension): Extension => extensionOf(s.sources, e.pkg) ?? e;
  const row = (inLang: boolean) => (e: Extension): HTMLElement => {
    const own = s.repos?.find((r) => !r.builtIn && (r.id === e.repo || r.url === e.repo)); const bits = [e.host || (e.ownServer ? t('mangaExtOwnFor') : ''), inLang && e.langs.length === 1 ? '' : e.ownServer ? '' : langsText(e.langs), own ? own.name : ''].filter(Boolean);
    return h('div', { class: `mx-row mx-extension${e.supported ? '' : ' no'}`, 'data-key': `${e.pkg}|${inLang}`, 'data-pkg': e.pkg },
      h('button', { type: 'button', class: 'mx-open', onclick: () => extensionSheet(extensionOf(sourcesAllowed(s.sources), e.pkg) ?? e, s.exts, s.repos ?? [], whole(e)) }, face(e.name, e.icon), h('span', { class: 'mx-main' }, h('b', null, h('bdi', null, e.name), e.warning === 'adult' ? h('span', { class: 'mx-badge' }, '18+') : null), h('small', null, e.supported ? bits.map(iso).join(' · ') : whyText(e.why)))),
      e.supported ? toggle(e.name, isOn(e, mangaPrefs().off), (on) => { setMangaPrefs({ off: setOn(mangaPrefs().off, whole(e), on) }); }) : null);
  };
  const grids = new Map<string, VGridEl<Extension>>();
  const gridOf = (key: string, items: Extension[], inLang: boolean): VGridEl<Extension> => { let g = grids.get(key); if (g) g.vg!.set(items, row(inLang)); else { g = vgrid(items, { cls: 'mx-grid', card: row(inLang), estimate: 64, overscan: 4 }); grids.set(key, g); } return g; };
  const NAME: Record<Exclude<ExtGroup['kind'], 'lang'>, Key> = { pinned: 'mangaExtPinned', own: 'mangaExtServers', many: 'mangaExtMany', cannot: 'mangaExtCannot' };
  const groupEl = (g: ExtGroup): HTMLElement => {
    const open = kept.open.has(g.key); const own = g.kind === 'lang' ? langName(g.lang!, true) : ''; const said = g.kind === 'lang' ? langName(g.lang!) : t(NAME[g.kind as keyof typeof NAME]);
    const head = h('button', { type: 'button', class: 'mx-head', 'aria-expanded': String(open), onclick: () => { if (kept.open.has(g.key)) kept.open.delete(g.key); else kept.open.add(g.key); drawList(); } },
      h('span', { class: 'mx-t' }, h('b', { dir: 'auto' }, said), own && own !== said ? h('small', { dir: 'auto' }, own) : null), h('span', { class: 'mx-n' }, num(g.items.length)), icon('chevronDown'));
    return h('section', { class: 'mx-group' + (open ? ' open' : ''), 'data-group': g.key }, h('div', { class: 'mx-headrow' }, head, g.kind === 'pinned' && g.items.length > 1 ? h('button', { type: 'button', class: 'btn text small', onclick: () => orderSheet(g.items) }, t('mangaExtOrder')) : null), open ? gridOf(g.key, g.items, g.kind === 'lang') : null);
  };
  function drawList(): void {
    if (onRepos) return; const q = find.value.trim(); clear.hidden = !find.value; const top = host.scrollTop;
    if (s.busy && !s.exts.length) { list.replaceChildren(waitBlock(t('mangaExtStarting'))); return; }
    if (s.fault) { list.replaceChildren(faultBlock(t('mangaExtFailed'), () => void load())); return; }
    if (!s.exts.length) { list.replaceChildren(h('div', { class: 'mx-say' }, h('span', { class: 'mx-glyph' }, icon('puzzle')), h('p', null, t('mangaExtNone')), pc ? null : h('button', { type: 'button', class: 'btn tonal', onclick: () => navigate(REPOS) }, t('mangaRepos')))); return; }
    if (q) { const hit = findExtensions(s.exts, q, langWords); list.replaceChildren(hit.length ? gridOf('?', hit, false) : h('div', { class: 'mx-say' }, h('span', { class: 'mx-glyph' }, icon('search')), h('p', { dir: 'auto' }, t('mangaExtNoHit')))); return; }
    const focus = (document.activeElement as HTMLElement | null)?.closest?.('.mx-headrow')?.parentElement?.dataset.group;
    list.replaceChildren(...groupExtensions(s.exts, { langs: readingLangs(), pinned: mangaPrefs().sources }).map(groupEl)); host.scrollTop = top;
    if (focus) list.querySelector<HTMLElement>(`[data-group="${CSS.escape(focus)}"] .mx-head`)?.focus({ preventScroll: true });
  }
  let typing = 0; const search = (): void => { kept.q = find.value; host.scrollTop = Math.min(host.scrollTop, Math.max(0, bar.offsetTop - 8)); drawList(); };
  // (Kept at once: the page can be left before the list has followed.)
  find.addEventListener('input', () => { kept.q = find.value; clearTimeout(typing); typing = window.setTimeout(search, 90); });
  find.addEventListener('keydown', (e) => { if (e.key === 'Escape' && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ''; search(); } });

  /* ----- repositories ----- */
  const setRepo = async (r: EngineRepo, on: boolean): Promise<void> => { try { await s.engine!.setRepo(r.id, { on }); r.on = on; tellRepos(); if (on && r.ownServer) void askServer(r.id).catch(() => undefined); } catch { toast(t('mangaExtNotKept'), 'error', 4000); void load(); } };
  /** One for a server of the reader's own does nothing without its address: switched on, it is asked for at once. */
  const askServer = async (id: string): Promise<void> => { const r = (await s.engine!.repos()).find((x) => x.id === id); const own = extensionsOf(sourcesAllowed(await s.engine!.sources())).find((e) => e.ownServer && (e.repo === id || e.repo === r?.url)); if (own && !gone) extensionSheet(own, s.exts, s.repos ?? []); };
  const removeRepo = async (r: EngineRepo): Promise<void> => {
    try { await s.engine!.removeRepo(r.id); } catch { toast(t('mangaExtNotKept'), 'error', 4000); return; } tellRepos();
    offerUndo(t('mangaRepoRemoved', { name: iso(r.name) }), async () => { const back = await s.engine!.addRepo(r.url, r.key, mayReplace(r.url)); if (!r.on) await s.engine!.setRepo(back.id, { on: false }); tellRepos(); }, async () => { const now = (await s.engine!.repos()).find((x) => x.url === r.url); if (now) await s.engine!.removeRepo(now.id); tellRepos(); });
  };
  const faultText = (r: EngineRepo): string => { const k = r.error!.kind; return t(k === 'key-changed' ? (r.builtIn ? 'mangaRepoKeyBuilt' : 'mangaRepoKey') : k === 'unsigned' ? 'mangaRepoUnsigned' : k === 'no-answer' ? (r.at ? 'mangaRepoNoAnswer' : 'mangaRepoNever') : 'mangaRepoGone'); };
  const copy = (r: EngineRepo): void => { void navigator.clipboard?.writeText(r.url).then(() => toast(t('copied'))); };
  function repoSheet(r: EngineRepo): void {
    const sh = openSheet(r.name, t('close')); sh.el.classList.add('mx-sheet', 'mx-repo'); const adult = adultOn(), c = repoCounts(r, adult);
    const check = h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { check.disabled = true; check.replaceChildren(h('span', { class: 'spinner tiny' }), t('mangaRepoCheck')); try { const all = await s.engine!.repos(true); tellRepos(); const now = all.find((x) => x.id === r.id); sh.close(); if (now) repoSheet(now); } catch (e) { toast(repoFault(e) === 'no-answer' ? t('mangaLookNoAnswer', { host: iso(repoPlace(r.url)) }) : t('mangaRepoGone'), 'error', 4000); check.disabled = false; check.replaceChildren(icon('refresh'), t('mangaRepoCheck')); } } }, icon('refresh'), t('mangaRepoCheck')) as HTMLButtonElement;
    sh.body.append(...some(r.error ? h('div', { class: 'mx-note bad' }, icon('alert'), h('span', { class: 'mx-t', dir: 'auto' }, faultText(r))) : null,
      h('div', { class: 'mx-facts' },
        c.all ? fact('puzzle', h('span', null, countExt(c.all), adult && r.adult ? h('span', { class: 'mx-badge' }, `18+ · ${num(r.adult)}`) : null), c.only ? t('mangaExtOnly', { n: num(c.only) }) : null) : null,
        r.langs.length ? fact('globe', cap(langsText(r.langs, { own: true, most: 4 })), r.ownServer ? t('mangaExtOwnFor') : null) : null,
        fact('link', h('bdi', { dir: 'ltr', class: 'mx-url' }, r.url.replace(/^https:\/\//, ''))),
        fact('key', h('bdi', { dir: 'ltr', class: 'mx-key' }, keyText(r.key, true)), t('mangaSignedNote')),
        r.at ? fact('refresh', t('mangaRepoChecked', { when: formatRowDate(r.at) })) : null),
      h('div', { class: 'mx-acts' }, r.error?.kind === 'key-changed' && !r.builtIn ? h('button', { type: 'button', class: 'btn primary small', onclick: () => addRepoSheet(r.url) }, icon('search'), t('mangaRepoLook')) : r.on ? check : '', h('button', { type: 'button', class: 'btn tonal small', onclick: () => copy(r) }, icon('copy'), t('copyLink')))));
    if (!r.builtIn) sh.actions.append(h('button', { type: 'button', class: 'btn danger', onclick: () => { sh.close(); void removeRepo(r); } }, icon('trash'), t('remove')));
  }
  function repoMenu(ev: Event, r: EngineRepo): void {
    const m = openSheet(r.name, t('close'), { at: ev, menu: true }); const it = (ic: string, label: string, run: () => void, cls = ''): HTMLElement => h('button', { type: 'button', class: `mx-item ${cls}`, onclick: () => { m.close(); run(); } }, icon(ic), h('span', null, label));
    m.el.classList.add('mx-menu'); m.body.append(it('eye', t('details'), () => repoSheet(r)), it('copy', t('copyLink'), () => copy(r)), it('trash', t('remove'), () => void removeRepo(r), 'danger'));
  }
  const repoRow = (r: EngineRepo, most: boolean): HTMLElement => {
    const key = r.error?.kind === 'key-changed' && !r.builtIn; const bad = !!r.error && r.on;
    return h('div', { class: `mx-row mx-reporow${bad ? ' bad' : ''}`, 'data-key': r.id, 'data-repo': r.id },
      h('button', { type: 'button', class: 'mx-open', onclick: () => repoSheet(r) }, face(r.name), h('span', { class: 'mx-main' }, h('b', { dir: 'auto' }, r.name), h('small', null, bad ? faultText(r) : repoLine(r, most)))),
      r.builtIn ? null : iconButton('more', `${t('mangaRepoOne')} ${r.name}`, (e) => repoMenu(e, r)),
      toggle(r.name, r.on, (on) => setRepo(r, on)),
      key && r.on ? h('div', { class: 'mx-under' }, h('button', { type: 'button', class: 'btn tonal small mx-lookagain', onclick: () => addRepoSheet(r.url) }, t('mangaRepoLook'))) : null);
  };
  function drawRepos(): void {
    if (!onRepos && !pc) {
      const n = s.repos?.filter((r) => r.on && shown(r)).length ?? 0; toRepos.replaceChildren(icon('storage'), h('span', { class: 'mx-t' }, h('b', null, t('mangaRepos')), h('small', null, s.repos?.filter((r) => r.on && shown(r)).slice(0, 3).map((r) => iso(r.name)).join(' · ') || t('mangaExtNone'))), n ? h('span', { class: 'mx-n' }, num(n)) : '', icon('chevronRight')); toRepos.hidden = !s.repos; return;
    }
    if (!s.repos) { repoBox.replaceChildren(s.fault ? faultBlock(t('mangaExtFailed'), () => void load()) : waitBlock(t('mangaExtStarting'))); return; }
    const mine = s.repos.filter((r) => !r.builtIn), built = s.repos.filter((r) => r.builtIn && shown(r)); const most = built.reduce<EngineRepo | null>((a, r) => (!a || r.extensions > a.extensions ? r : a), null);
    patchKids(repoBox, [...(mine.length ? [h('h3', { 'data-key': 'mine' }, t('mangaReposMine')), ...mine.map((r) => repoRow(r, false))] : []), ...(built.length ? [h('h3', { 'data-key': 'built' }, t('mangaReposBuilt')), ...built.map((r) => repoRow(r, r === most))] : [])]);
  }
  // (A built-in one with nothing but what is for adults is not here while that is switched off.)
  const shown = (r: EngineRepo): boolean => repoHere(r, adultOn());
  const drawWait = (): void => { wait.hidden = !s.waits && !s.stopped; wait.replaceChildren(icon(s.waits ? 'hand' : 'globe'), h('span', { class: 'mx-t' }, h('b', null, t(s.waits ? 'mangaWait' : 'mangaStopped')), s.waits ? h('small', null, t('mangaWaitSub')) : null), h('span', { class: 'mx-n' }, num(s.waits || s.stopped)), icon('chevronRight')); };

  /* ----- read, and read again when something changes ----- */
  let turn = 0; const look = (): string => { const p = mangaPrefs(); return JSON.stringify([adultOn(), p.sources, p.languages]); }; let last = look();
  const settle = (): void => { s.exts = extensionsOf(sourcesAllowed(s.sources)); last = look(); drawList(); drawRepos(); };
  async function load(): Promise<void> {
    const mine = ++turn; s.busy = true; if (s.fault) { s.fault = false; drawList(); drawRepos(); }
    try {
      const engine = await readyEngine(); if (gone || mine !== turn) return; s.engine = engine;
      const [repos, sources] = await Promise.all([engine.repos(), engine.sources()]); if (gone || mine !== turn) return; s.repos = repos; s.sources = sources; s.busy = false; settle(); void waits();
    } catch { if (gone || mine !== turn) return; s.busy = false; s.fault = true; drawList(); drawRepos(); }
  }
  async function waits(): Promise<void> { const e = mangaEngine(); const [w, no] = await Promise.all([e?.waiting().catch(() => []) ?? [], e?.stopped?.().catch(() => []) ?? []]); if (gone) return; const all = sitesWaiting(w, s.sources); s.waits = all.filter((x) => !x.rest).length; s.stopped = sitesStopped(no, s.sources, all).length; drawWait(); }
  const onWait = (): void => void waits(); const onRepo = (): void => void load();
  const follow = (): void => {
    if (gone || !s.repos) return; if (look() !== last) { settle(); void waits(); return; }
    // (Only something switched on or off: the rows here follow, nothing moves.)
    const p = mangaPrefs(); const by = new Map(s.exts.map((e) => [e.pkg, e])); list.querySelectorAll<HTMLElement>('.mx-extension').forEach((el) => { const e = by.get(el.dataset.pkg!); const i = el.querySelector<HTMLInputElement>('.mx-switch'); if (e && i) { i.checked = isOn(e, p.off); i.toggleAttribute('checked', i.checked); } }); void waits();
  };
  // (The policy tells only what may be seen: what is switched off or pinned, and the languages, are told by themselves.)
  const off = onPolicyChange(follow); window.addEventListener('kt-manga-prefs', follow);
  window.addEventListener(MANGA_WAITING, onWait); window.addEventListener(REPOS_CHANGED, onRepo);
  // (Ctrl+F on a computer: this list's own search, wherever in the section one is.)
  const view = host.closest<HTMLElement>('.view') ?? host; const onKey = (e: KeyboardEvent): void => { if (e.key.toLowerCase() === 'f' && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && find.isConnected) { e.preventDefault(); find.focus(); find.select(); } };
  if (pc) view.addEventListener('keydown', onKey);

  /* ----- the page ----- */
  const bar = h('div', { class: 'mx-bar' }, h('label', { class: 'mx-find' }, icon('search'), find, clear));
  if (onRepos) root.append(h('header', { class: 'topbar mx-top' }, iconButton('back', t('back'), () => back(HOME)), h('h2', { class: 'title' }, t('mangaRepos')), iconButton('search', t('mangaExtFind'), () => { try { sessionStorage.setItem('kt.mx.find', '1'); } catch { /* not kept */ } navigate(HOME); })), h('div', { class: 'mx-in' }, note, wait, repoBox));
  else if (pc) root.append(h('div', { class: 'mx-main-col' }, bar, list), h('aside', { class: 'mx-side' }, note, wait, repoBox));
  else root.append(h('div', { class: 'mx-in' }, note, wait, toRepos, bar, list));
  // (Beside the list, the repositories stay in sight and scroll by themselves when they are higher than the window.)
  const size = pc ? new ResizeObserver(() => { const c = getComputedStyle(host); root.style.setProperty('--mx-h', `${host.clientHeight - parseFloat(c.paddingTop) - Math.min(24, parseFloat(c.paddingBottom))}px`); }) : null; size?.observe(host);
  toRepos.hidden = true; host.append(root); drawList(); drawRepos(); void load();
  if (wantFind && !onRepos) requestAnimationFrame(() => { bar.scrollIntoView({ block: 'start' }); find.focus({ preventScroll: true }); });
  return () => { gone = true; size?.disconnect(); clearTimeout(typing); off(); window.removeEventListener('kt-manga-prefs', follow); window.removeEventListener(MANGA_WAITING, onWait); view.removeEventListener('keydown', onKey); window.removeEventListener(REPOS_CHANGED, onRepo); root.remove(); };
}
