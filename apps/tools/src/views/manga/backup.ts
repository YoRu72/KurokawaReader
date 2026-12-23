// A manga backup, in and out. In: the file is looked at first — how much is in it, what comes, which works stood there
// twice, which extensions are not here — and only «Bring in» writes anything; it then goes on whatever page is open
// (bringing.ts), ends in what came, and can be taken back for a week. Out: the library as one file.
// What is proven to be one work is joined without a question and can be set apart here, before it comes, or later among
// the library's doubles; only what is merely likely is asked.
import css from '../../styles/manga-backup.css' with { type: 'text' };
import { formatDate, getLang, t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { activeProfile, profiles } from '../../library/profiles';
import { ktPlugin } from '../../native';
import { navigate } from '../../router';
import { onBack } from '../../ui/backstack';
import { h, icon, openSheet, toast } from '../../ui/dom';
import { canShareFiles, shareFiles } from '../../ui/shareMany';
import { confirmSheet } from '../../ui/askFirst';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import { ALL_PARTS, atWork, bring, brings, broughtBy, canUndo, running, undoBring, UNDO_FOR, type BringJob, type Bringing, type BringParts } from '../../manga/backupBring';
import { takeBackup } from '../../manga/backupFile';
import { BackupProblem, homeless, planBackup, planSum, works, type BackupPlan, type BackupTrouble, type PlanCard, type PlanEntry, type PlanPair } from '../../manga/backupPlan';
import { mangaEngine, type EngineRepo, type EngineSource } from '../../manga/engine';
import { libraryOf, libraryPort } from '../../manga/library';
import { adultOn, onPolicyChange } from '../../manga/policy';
import { readingLangs } from '../../manga/prefs';
import { engineReady } from '../../manga/updateRun';
import type { Work } from '../../manga/types';
import { follow, goOn, howFar, seen, whyStopped } from './bringing';
import { button, counted, cover, face, isPc, iso, langName, nChapters, num, nWorks, stateBlock, subPage, switchRow, titleOf } from './libraryUi';

type Key = keyof Strings;
const BAD: Record<BackupTrouble, Key> = { 'not-a-backup': 'mbkNot', 'old-json': 'mbkOld', 'too-big': 'mbkBig', broken: 'mbkCut', 'no-gzip': 'mbkCut', changed: 'mbkCut' };
const ASK = 3;
/** What is looked at: it stays while the reader adds a repository or looks something up. `here`: null, no extensions at all. */
interface Look { file: File; plan: BackupPlan; parts: BringParts; here: Set<string> | null; answered: Set<PlanPair>; more: number; profile: string }
let held: Look | null = null, drop = 0;
const hold = (l: Look | null): void => { held = l; clearTimeout(drop); };
const style = (): void => { if (!document.getElementById('manga-backup-css')) document.head.append(h('style', { id: 'manga-backup-css' }, css as string)); };
const here = (x: (HTMLElement | null | false | undefined)[]): HTMLElement[] => x.filter((y): y is HTMLElement => !!y);

export function render(host: HTMLElement): () => void {
  style(); const page = subPage(host, t('mbkTitle'), 'ml-backup', '/manga/library'), { body } = page; const stop = new AbortController(), { signal } = stop; let turn = 0, offs: (() => void)[] = [], step: 'start' | 'reading' | 'look' | 'doubles' | 'each' | 'going' | 'over' = 'start', at = 0;
  const gone = (): boolean => signal.aborted;
  /** What is on the page now; `top`: where it was left, for the look one comes back to. */
  function show(s: typeof step, title: string, l: (HTMLElement | null | false)[], foot: (HTMLElement | null | false)[] = [], top = 0): number {
    for (const f of offs) f(); offs = []; step = s; page.title.textContent = title; host.querySelector(':scope > .ml-foot')?.remove(); if (foot.some(Boolean)) host.append(h('div', { class: 'ml-foot' }, ...here(foot))); body.replaceChildren(...here(l)); body.scrollTop = top; return ++turn;
  }
  const tile = (label: string, n: number, id: string): HTMLElement => h('div', { class: 'mbk-tile', 'data-id': id }, h('b', null, num(n.toLocaleString('en'))), h('span', null, label));
  const row = (ic: string, label: string, note: string | null, run: () => void, id: string): HTMLElement => h('button', { type: 'button', class: 'ml-mi mbk-row', 'data-id': id, onclick: run }, icon(ic), h('span', { class: 'grow ml-two' }, h('span', null, label), note ? h('small', { dir: 'auto' }, note) : null), icon('chevronRight'));
  const said = (ic: string, text: string, id: string, kind = ''): HTMLElement => h('p', { class: `mbk-said ${kind}`, 'data-id': id }, icon(ic), h('span', { class: 'grow', dir: 'auto' }, text));
  function bar(text: string, part: number, note?: string): { el: HTMLElement; set: (text: string, part: number, note?: string) => void } {
    const words = h('h2', { role: 'status' }), line = h('i', { class: 'mbk-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }), under = h('p', null), set = (s: string, p: number, n?: string): void => { if (words.textContent !== s) words.textContent = s; line.style.setProperty('--p', String(Math.min(1, p))); line.setAttribute('aria-valuenow', String(Math.round(p * 100))); under.textContent = n ?? ''; under.hidden = !n; };
    set(text, part, note); return { el: h('div', { class: 'mbk-wait' }, words, line, under), set };
  }

  /* ---------- a file is chosen; one is written; those brought in before ---------- */
  // (A phone's picker greys out what it does not know by its ending: there every file can be chosen, and is looked at.)
  const input = h('input', { type: 'file', ...(isPc() ? { accept: '.tachibk,.gz,.proto' } : {}), hidden: true, 'data-id': 'file', onchange: () => { const f = input.files?.[0]; input.value = ''; if (f) void read(f); } }) as HTMLInputElement;
  const pick = (label: Key = 'mbkPick'): HTMLButtonElement => button(t(label), () => input.click(), { kind: 'primary', icon: 'folder', id: 'pick' });
  function start(): void {
    hold(null); const l = libraryPort.all().length, before = h('section', { class: 'mbk-before', hidden: true }), out = l ? h('section', { class: 'mbk-card', 'data-id': 'out' }) : null; if (out) drawOut(out);
    const mine = show('start', t('mbkTitle'), [h('div', { class: 'mbk-two' }, h('section', { class: 'mbk-card', 'data-id': 'in' }, h('span', { class: 'mbk-ic', 'aria-hidden': 'true' }, icon('import')), h('h2', null, t('mbkInT')), h('p', null, t('mbkInNote')), h('div', { class: 'mbk-acts' }, pick(), isPc() ? h('small', null, t('mbkDrop')) : null)), out), before]);
    void brings().catch((): BringJob[] => []).then((all) => { if (gone() || mine !== turn) return; const past = all.filter((j) => (running(j.id) ? false : j.state === 'stopped' || j.state === 'running' || canUndo(j))); if (!past.length) return; before.hidden = false; before.replaceChildren(h('h3', null, t('mbkBefore')), h('div', { class: 'ml-rows' }, ...past.map(old))); });
  }
  function old(j: BringJob): HTMLElement {
    const cut = j.state === 'stopped' || j.state === 'running', n = j.sum.added + j.sum.joined; return h('div', { class: 'ml-mi mbk-old', 'data-id': j.id }, h('span', { class: 'grow ml-two' }, h('span', null, formatDate(j.at)), h('small', { dir: 'auto' }, cut ? t('mbkHalted', howFar(j)) : n ? nWorks(n) : t('mbkNothing'))),
      cut && j.why !== 'file' ? button(t('mlGoOnCheck'), () => void again(j), { kind: 'tonal', small: true, id: 'resume' }) : null, canUndo(j) ? button(t('undo'), () => void back(j), { kind: 'text', small: true, id: 'undo' }) : null);
  }
  const again = async (j: BringJob): Promise<void> => { const b = await goOn(j.id); if (gone()) return; if (b) watch(b); else trouble(t('mbkCut')); };
  const trouble = (text: string): void => { show('start', t('mbkTitle'), [h('div', { class: 'mbk-bad', role: 'alert' }, stateBlock('alert', text, null, pick('mbkPickOther')))]); };

  /* ---------- out ---------- */
  function drawOut(el: HTMLElement): void {
    const go = button(t('mbkOutGo'), () => void write(el), { kind: 'tonal', icon: 'download', id: 'save' }); el.replaceChildren(h('span', { class: 'mbk-ic', 'aria-hidden': 'true' }, icon('download')), h('h2', null, t('mbkOutT')), h('p', null, t('mbkOutNote')), h('div', { class: 'mbk-acts' }, go));
  }
  async function write(el: HTMLElement): Promise<void> {
    const cut = new AbortController(), wait = bar(t('mbkOuting', { p: num(0) }), 0), acts = el.querySelector('.mbk-acts')!; signal.addEventListener('abort', () => cut.abort()); acts.replaceChildren(wait.el, button(t('mlStop'), () => { cut.abort(); drawOut(el); }, { kind: 'text', id: 'stop' })); wait.el.classList.add('small');
    try {
      const X = await import('../../manga/mihonExport'), e = mangaEngine(), sources = await soon(), stores = e && sources ? await e.repos().catch((): EngineRepo[] => []) : [];
      const made = await X.exportFor(undefined, { sources: sources ?? [], stores: stores.filter((r) => !r.ownServer).map((r) => ({ url: r.url, name: r.name, key: r.key })), signal: cut.signal, progress: (p) => wait.set(t('mbkOuting', { p: num(Math.floor(p * 100)) }), p) }); cut.signal.throwIfAborted(); const put = await saveFile(made.file, made.name); if (gone()) return; if (!put) { drawOut(el); return; }
      const n = made.without.length; acts.replaceChildren(...here([said('check', t('mbkSaved'), 'saved', 'good'), h('small', { class: 'mbk-path', dir: 'ltr' }, put.path ?? made.name), put.act && button(put.act.label, put.act.run, { kind: 'tonal', id: 'where', icon: put.act.icon }), n ? row('puzzle', counted(n, 'mbkLeft1', 'mbkLeftN'), null, () => unplaced(made.without), 'without') : null]));
    } catch (e) { if (cut.signal.aborted) return; console.warn('manga', e); drawOut(el); toast(t('mbkSaveBad'), 'error', 5000); }
  }
  function unplaced(l: readonly { key: string; title: string }[]): void { const sh = openSheet(t('mlSrcGoneNote'), t('close')); sh.el.classList.add('ml-sheet'); sh.body.append(vgrid([...l], { cls: 'ml-rows', card: (w) => { const e = libraryPort.get(w.key); return h('div', { class: 'ml-mi' }, e ? cover({ key: w.key, work: e.work, title: w.title }) : null, h('span', { class: 'grow', dir: 'auto' }, w.title)); }, estimate: 74 })); }

  /* ---------- the file is read ---------- */
  async function read(file: File): Promise<void> {
    const cut = new AbortController(); signal.addEventListener('abort', () => cut.abort()); const wait = bar(t('mbkReading', { p: num(0) }), 0), mine = show('reading', t('mbkTitle'), [wait.el], [h('span', { class: 'grow' }), button(t('mlStop'), start, { kind: 'text', id: 'stop' })]); offs.push(() => cut.abort());
    try {
      const sources = await soon(), lib = libraryOf(); cut.signal.throwIfAborted(); const plan = await planBackup(file, { library: lib, links: lib.links(), sources: sources ?? [], langs: [getLang(), ...readingLangs()], signal: cut.signal, progress: (p) => wait.set(t('mbkReading', { p: num(Math.floor(p * 100)) }), p) }); if (gone() || mine !== turn) return;
      hold({ file, plan, parts: { ...ALL_PARTS }, here: sources && new Set(sources.map((s) => s.id)), answered: new Set(), more: ASK, profile: activeProfile().id }); look();
    } catch (e) { if (!gone() && mine === turn) { if (!(e instanceof BackupProblem)) console.warn('manga', e); trouble(t(e instanceof BackupProblem ? BAD[e.kind] : 'mbkCut')); } }
  }

  /* ---------- the look ---------- */
  const kept = (c: PlanCard): PlanEntry[] => c.entries.filter((e) => e.kept), fresh = (c: PlanCard): PlanEntry[] => (c.here ? kept(c).filter((e) => !e.known) : kept(c)), doubled = (c: PlanCard): boolean => c.on && fresh(c).length > (c.here ? 0 : 1);
  const open = (l: Look): PlanPair[] => { const by = new Map(l.plan.cards.map((c) => [c.id, c])); return l.plan.pairs.filter((p) => !l.answered.has(p) && by.get(p.a)?.on && (p.here ? libraryPort.get(p.here) : by.get(p.b!)?.on)); };
  /** Works no extension here has. */
  const lonely = (l: Look): number => (l.here ? l.plan.cards.filter((c) => c.on && !c.here && !c.entries.some((e) => l.here!.has(e.source) || !e.source)).length : 0);
  function look(top = 0): void {
    const l = held; if (!l) { start(); return; } const { plan, parts } = l, s = planSum(plan); const go = button(t('mbkGo'), () => void begin(), { kind: 'primary', id: 'bring' }), count = h('span', { class: 'grow' }), tiles = h('div', { class: 'mbk-tiles' }), more = h('div', { class: 'ml-rows' }), sw = new Map<keyof BringParts, HTMLElement>();
    const part = (k: keyof BringParts, ic: string, label: string, note: string | null): HTMLElement => { const el = switchRow(label, parts[k], (on) => { parts[k] = on; say(); }, note ?? undefined, `part_${k}`); el.prepend(icon(ic)); el.querySelector('small')?.setAttribute('dir', 'auto'); sw.set(k, el); return el; };
    const say = (): void => {
      const now = planSum(plan), chosen = works(plan, parts), mine = chosen.filter((g) => !g.hidden), n = mine.filter((g) => g.kept || g.here).length || mine.length, away = lonely(l); tiles.replaceChildren(...here([tile(t('mbkTIn'), now.entries, 'in'), tile(t('mbkRead'), now.read, 'read'), tile(t('mlDoubles'), now.doubles, 'doubles'), l.here && tile(t('mbkAway'), away, 'away')])); tiles.style.setProperty('--n', String(tiles.childElementCount));
      count.replaceChildren(h('b', null, nWorks(n)), profiles().length > 1 ? h('small', { dir: 'auto' }, t('mbkTo', { name: iso(activeProfile().name) })) : ''); go.disabled = !chosen.length;
      for (const [k, on] of [['categories', parts.library], ['others', parts.progress]] as const) { const i = sw.get(k)?.querySelector('input'); if (i) { i.disabled = !on; sw.get(k)!.classList.toggle('off', !on); } }
      const ask = open(l).length, joins = plan.cards.filter(doubled).length, away2 = plan.sources.filter((x) => x.state !== 'here'), names = away2.map((x) => (x.state === 'device' ? t('mbkDevice') : x.name)).filter(Boolean), on = plan.cards.filter((c) => c.on).length;
      more.replaceChildren(...here([joins || ask || l.answered.size ? row('layers', t('mlDoubles'), [ask ? counted(ask, 'mbkAsk1', 'mbkAskN') : '', joins ? counted(joins, 'mbkJoins1', 'mbkJoinsN') : ''].filter(Boolean).join(' · ') || null, doubles, 'doubles') : null,
        l.here && away2.length ? row('puzzle', t('mbkGone'), names.slice(0, 2).map(iso).join(t('mlComma')) + (away2.length > 2 ? ` +${num(away2.length - 2)}` : ''), () => away1(l), 'gone') : null, plan.cards.length ? row('checks', t('mbkEach'), t('mlShown', { a: num(on), b: num(plan.cards.length) }), each, 'each') : null]));
    };
    const cats = plan.categories.map((c) => iso(c.name)), stores = h('div', { class: 'ml-rows' }); say();
    show('look', t('mbkTitle'), [plan.again ? said('info', t('mbkAgain', { d: formatDate(plan.again) }), 'again', 'box') : null, tiles, h('div', { class: 'ml-cols mbk-cols' }, h('section', null, h('h3', null, t('mbkWhat')), h('div', { class: 'mbk-parts' }, part('library', 'library', t('mlLibrary'), nWorks(s.added + s.joined)), part('progress', 'checks', t('mbkPRead'), t('mbkPReadNote')), s.others ? part('others', 'history', t('mbkOthers'), nWorks(s.others)) : null,
      plan.categories.length ? part('categories', 'folder', t('mlCats'), cats.slice(0, 4).join(t('mlComma')) + (cats.length > 4 ? ` +${num(cats.length - 4)}` : '')) : null, part('settings', 'settings', t('mbkSettings'), t('mbkSettingsNote')))), h('section', null, h('h3', null, t('mbkLook')), more, stores)),
      // (What stays out of sight while the switch for adults is off comes in too, and no word or number here says so.)
      plan.damaged ? said('alert', counted(plan.damaged, 'mbkDam1', 'mbkDamN'), 'damaged') : null], [count, go], top);
    void offer(l, stores);
    async function begin(): Promise<void> { go.disabled = true; go.replaceChildren(h('span', { class: 'spinner tiny' }), h('span', null, t('mbkGo'))); const b = await bring(l!.file, plan, parts, undefined, l!.file.name).catch((e) => { console.warn('manga', e); return undefined; }); if (!b) { if (!gone()) { toast(t(b === null ? 'mbkRoom' : 'mbkCut'), 'error', 6000); look(body.scrollTop); } return; } hold(null); follow(b); if (!gone()) watch(b); }
  }
  /** The repositories the file names that are not here: offered, never added by themselves. */
  async function offer(l: Look, el: HTMLElement): Promise<void> {
    const e = mangaEngine(); if (!l.plan.stores.length || !e || !l.here) return; const mine = turn, repos = await e.repos().catch((): EngineRepo[] | null => null); if (!repos || gone() || mine !== turn) return; const { repoAddresses } = await import('../../manga/repos'), bare = (u: string): string => u.replace(/^https?:\/\//, '').replace(/\/+$/, '').toLowerCase(), have = new Set(repos.flatMap((r) => [bare(r.url), ...repoAddresses(r.url).map(bare)]));
    const l2 = l.plan.stores.filter((s) => /^https:\/\//i.test(s.url) && ![s.url, ...repoAddresses(s.url)].some((u) => have.has(bare(u)))); if (gone() || mine !== turn) return;
    el.replaceChildren(...l2.map((s) => h('div', { class: 'ml-mi mbk-row', 'data-id': 'store' }, icon('link'), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, s.name || new URL(s.url).hostname), h('small', null, t('mbkStore'))), button(t('mlAdd'), () => void import('./addRepo').then((m) => m.addRepoSheet(s.url)), { kind: 'tonal', small: true, id: 'add' }))));
  }
  function away1(l: Look): void {
    const list = l.plan.sources.filter((s) => s.state !== 'here'), sh = openSheet(t('mbkGone'), t('close')); sh.el.classList.add('ml-sheet', 'mbk-gone');
    sh.body.append(h('p', { class: 'ml-dim' }, t('mbkGoneNote')), h('div', { class: 'ml-rows' }, ...list.map((s) => { const name = s.state === 'device' ? t('mbkDevice') : s.name || t('mbkNoName'); return h('div', { class: 'ml-mi' }, s.state === 'device' ? h('span', { class: 'ml-face none', 'aria-hidden': 'true' }, icon('folder')) : face(name), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, name), s.state !== 'device' && s.lang && s.lang !== 'all' ? h('small', null, langName(s.lang)) : null), h('b', null, num(s.works))); })));
  }

  /* ---------- the doubles in it ---------- */
  const from = (l: Look, e: PlanEntry): string => (e.source === '0' ? t('mbkDevice') : l.plan.from[e.source]?.name ?? '');
  /** One entry as a work of its own: its own name and picture beside the other's. */
  const single = (c: PlanCard, e: PlanEntry): Work => ({ ...c.work, key: e.at, ids: {}, titles: [{ text: e.title, kind: 'main', from: e.source }], sourceRefs: c.work.sourceRefs.filter((r) => `src:${r.sourceId}|${r.url}` === e.at), cover: e.cover });
  interface Half { key: string; work: Work; title: string; from: string; what: string }
  const ofEntry = (l: Look, c: PlanCard, e: PlanEntry): Half => ({ key: e.at, work: single(c, e), title: e.title, from: from(l, e), what: [e.chapters ? nChapters(e.chapters) : '', t('mlReadN', { n: num(e.read) })].filter(Boolean).join(' · ') });
  const ofMine = (key: string): Half | null => { const e = libraryPort.get(key); return e && { key, work: e.work, title: titleOf(e.work), from: t('mbkYours'), what: t('mlReadN', { n: num(e.readKeys.length) }) }; };
  const ofCard = (l: Look, c: PlanCard): Half => { const e = [...kept(c)].sort((a, b) => b.read - a.read || b.chapters - a.chapters)[0]; return ofEntry(l, c, e); };
  const half = (x: Half, ...act: (HTMLElement | null)[]): HTMLElement => h('div', { class: 'mbk-half' }, cover({ key: x.key, work: x.work, title: x.title }), h('span', { class: 'ml-two' }, h('span', { dir: 'auto' }, x.title), h('small', { dir: 'auto' }, x.from), h('small', null, x.what)), ...act);
  function doubles(): void {
    const l = held; if (!l) { start(); return; } at = step === 'look' ? body.scrollTop : at; const { plan } = l, by = new Map(plan.cards.map((c) => [c.id, c])), asks = h('section', { class: 'ml-asks' }), sure = plan.cards.filter((c) => doubled(c) || c.entries.some((e) => e.apart)).sort((a, b) => a.title.localeCompare(b.title, getLang(), { numeric: true })), head = h('h3', null);
    const drawAsks = (): void => {
      const now = open(l); asks.hidden = !now.length; asks.replaceChildren(...(now.length ? [h('h3', null, t('mlMaybe'), h('small', null, num(now.length))), h('div', { class: 'mbk-list' }, ...now.slice(0, l.more).map((p) => {
        const a = by.get(p.a)!, b = p.here ? ofMine(p.here) : ofCard(l, by.get(p.b!)!); const tell = (join: boolean): void => { p.join = join; if (join) delete p.apart; else p.apart = true; l.answered.add(p); drawAsks(); toast(t(join ? 'mlJoinedOne' : 'mlKept', { t: iso(a.title) }), 'info', 5000, { label: t('undo'), run: () => { p.join = false; delete p.apart; l.answered.delete(p); if (step === 'doubles' && !gone()) drawAsks(); } }); };
        return h('div', { class: 'mbk-pair', 'data-id': 'ask' }, h('div', { class: 'mbk-halves' }, half(ofCard(l, a)), b && half(b)), h('div', { class: 'mbk-pairs-row' }, button(t('mlKeepBoth'), () => tell(false), { kind: 'text', small: true, id: 'keep' }), button(t('mlJoin'), () => tell(true), { kind: 'tonal', small: true, id: 'join' })));
      })), now.length > l.more ? button(t('mlMoreOf', { n: num(now.length - l.more) }), () => { l.more += 10; drawAsks(); }, { kind: 'text', id: 'more' }) : ''] : []));
    };
    let grid: VGridEl<PlanCard> | null = null; const count = (): void => { head.textContent = counted(planSum(plan).doubles, 'mlJoined1', 'mlJoinedN'); };
    const set = (e: PlanEntry, apart: boolean): void => { if (apart) e.apart = true; else delete e.apart; count(); grid!.vg!.set(sure); };
    // (Taken out: the ones after the first; the first is what they are joined with.)
    const card = (c: PlanCard): HTMLElement => {
      const l1 = c.here ? [null, ...fresh(c)] : [...kept(c)].sort((a, b) => Number(!!a.apart) - Number(!!b.apart) || b.read - a.read || b.chapters - a.chapters || a.n - b.n); const say = (e: PlanEntry): HTMLElement => button(t(e.apart ? 'mlJoin' : 'mlNotSame'), () => set(e, !e.apart), { kind: e.apart ? 'tonal' : 'text', small: true, id: e.apart ? 'join' : 'apart' });
      const one = (e: PlanEntry | null, ...x: (HTMLElement | null)[]): HTMLElement | null => { const y = e ? ofEntry(l, c, e) : ofMine(c.here!.key), el = y && half(y, ...x); if (e?.apart) el?.classList.add('apart'); return el; };
      if (l1.length === 2) { const e = l1[1]!; return h('div', { class: 'mbk-pair', 'data-id': String(c.id) }, h('div', { class: 'mbk-halves' }, ...here([one(l1[0]), one(e)])), h('div', { class: 'mbk-pairs-row' }, e.apart ? h('span', { class: 'grow' }, t('mbkTwo')) : null, say(e))); }
      return h('div', { class: 'mbk-pair many', 'data-id': String(c.id) }, ...here(l1.map((e, i) => one(e, i && e ? say(e) : null))));
    };
    if (sure.length) grid = vgrid(sure, { cls: 'mbk-list', card, estimate: 168 }); drawAsks(); count(); show('doubles', t('mlDoubles'), [asks, sure.length ? h('section', null, head, grid) : null]);
  }

  /* ---------- one by one ---------- */
  function each(): void {
    const l = held; if (!l) { start(); return; } at = step === 'look' ? body.scrollTop : at; const all = [...l.plan.cards].map((c) => ({ c, title: c.here?.title ?? c.title, find: [c.title, ...c.work.titles.map((x) => x.text)].join('\n').toLocaleLowerCase() })).sort((a, b) => a.title.localeCompare(b.title, getLang(), { numeric: true })); type It = (typeof all)[number]; let list = all;
    const field = h('input', { type: 'search', placeholder: t('mlFind', { n: num(all.length) }), 'aria-label': t('mlFind', { n: num(all.length) }), dir: 'auto', enterkeyhint: 'search', autocomplete: 'off' }), count = h('span', { class: 'grow' }), every = button('', () => { const on = list.every((x) => x.c.on); for (const x of list) x.c.on = !on; say(); grid.vg!.set(list); }, { kind: 'text', small: true, id: 'all' });
    const say = (): void => { count.textContent = t('mlShown', { a: num(all.filter((x) => x.c.on).length), b: num(all.length) }); every.lastElementChild!.textContent = t(list.every((x) => x.c.on) ? 'mlPickNone' : 'mlPickAll'); every.disabled = !list.length; };
    const note = (c: PlanCard): string => { const e = kept(c).length ? kept(c) : c.entries; return [c.here ? t('mbkJoin') : '', nChapters(Math.max(...e.map((x) => x.chapters))), t('mlReadN', { n: num(Math.max(...e.map((x) => x.read))) })].filter(Boolean).join(' · '); };
    const card = (x: It): HTMLElement => h('label', { class: 'ml-mi mbk-one' }, cover({ key: x.c.here?.key ?? x.c.work.key, work: x.c.work, title: x.title }), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, x.title), h('small', null, note(x.c))), h('input', { type: 'checkbox', role: 'switch', checked: x.c.on, 'aria-label': x.title, onchange: (e: Event) => { x.c.on = (e.target as HTMLInputElement).checked; say(); } }));
    const grid = vgrid(all, { cls: 'ml-two-col', card, estimate: 76 }), none = h('p', { class: 'ml-dim', hidden: true }); field.addEventListener('input', () => { const q = field.value.trim().toLocaleLowerCase(); list = q ? all.filter((x) => x.find.includes(q)) : all; none.hidden = !!list.length; none.textContent = t('mlNoHit', { q: iso(field.value.trim()) }); grid.vg!.set(list); say(); });
    show('each', t('mbkEach'), [h('div', { class: 'mbk-find' }, h('label', { class: 'mf-field' }, icon('search'), field), every), none, grid], [count, button(t('done'), () => look(at), { kind: 'primary', id: 'done' })]); say();
  }

  /* ---------- it comes in ---------- */
  function watch(b: Bringing): void {
    const text = (j: BringJob): string => t('mbkGoing', howFar(j)), part = (j: BringJob): number => (j.total ? j.done / j.total : 0), wait = bar(text(b.job), part(b.job), t('mbkGoNote')), halt = button(t('mlStop'), () => { halt.disabled = true; void b.stop(); }, { kind: 'text', id: 'stop' }); show('going', t('mbkTitle'), [wait.el], [h('span', { class: 'grow' }), halt]); offs.push(b.on((j) => { if (j.state === 'running') wait.set(text(j), part(j), t('mbkGoNote')); }));
    const mine = turn; void b.end.then((j) => { if (!gone() && mine === turn) over(j); });
  }
  /** What is never kept here: its number, and why only where the switch for adults is on. */
  const barred = (n: number): HTMLElement => { const text = t('mbkBarred', { n: num(n) }); return adultOn() ? h('details', { class: 'mbk-why', 'data-id': 'barred' }, h('summary', { class: 'mbk-said' }, icon('info'), h('span', { class: 'grow' }, text), icon('chevronDown')), h('p', null, t('mbkBarredWhy'))) : said('info', text, 'barred'); };
  function over(j: BringJob): void {
    seen.last = null; const cut = j.state !== 'done', s = j.sum, n = s.added + s.joined; const undo = canUndo(j) && (n || s.others) ? button(t('undo'), () => void back(j), { kind: 'text', icon: 'undo', id: 'undo' }) : null, extra = h('div', { class: 'ml-rows mbk-next' });
    const main = cut ? (j.why === 'file' ? pick('mbkPickOther') : button(t('mlGoOnCheck'), () => void again(j), { kind: 'primary', id: 'resume' })) : button(t('mbkOpen'), () => navigate('/manga/library'), { kind: 'primary', icon: 'library', id: 'library' });
    if (s.doubles) extra.append(row('layers', t('mlDoubles'), counted(s.doubles, 'mlJoined1', 'mlJoinedN'), () => navigate('/manga/library/doubles'), 'doubles')); const tiles = here([s.added || !s.joined ? tile(t('mbkNew'), s.added, 'added') : null, s.joined ? tile(t('mbkJoin'), s.joined, 'joined') : null, tile(t('mbkRead'), s.read, 'read'), s.others ? tile(t('mbkOthers'), s.others, 'others') : null]);
    const none = !cut && !n && !s.others; const mine = show('over', t('mbkTitle'), [h('div', { class: `mbk-end${cut ? ' cut' : ''}` }, h('span', { class: 'mbk-ic', 'aria-hidden': 'true' }, icon(cut ? 'alert' : 'check')), h('h2', null, cut ? whyStopped(j) : t(none ? 'mbkNothing' : 'mbkDone')), cut && j.why ? h('p', null, t('mbkHalted', howFar(j))) : null, !cut && undo ? h('p', null, t('mbkUntil', { d: formatDate((j.ended ?? j.at) + UNDO_FOR) })) : null, h('div', { class: 'mbk-acts' }, main, undo)),
      none ? null : h('div', { class: 'mbk-tiles', style: { '--n': String(tiles.length) } }, ...tiles), extra, s.damaged ? said('alert', counted(s.damaged, 'mbkDam1', 'mbkDamN'), 'damaged') : null, s.barred ? barred(s.barred) : null]);
    if (!cut && n) void Promise.all([soon(), broughtBy(j.id)]).then(([l, came]) => { if (!l || gone() || mine !== turn) return; const alone = homeless(libraryPort.all().filter((e) => came.has(e.workKey)), new Set(l.map((x) => x.id))); if (alone.length) extra.append(row('search', t('mbkFind'), `${t('mbkAway')}: ${num(alone.length)}`, () => void import('./migrate').then((m) => m.openMove(alone.map((e) => e.workKey))), 'find')); }).catch(() => undefined);
  }
  async function back(j: BringJob): Promise<void> {
    if (!(await confirmSheet(t('mbkUndoAsk'), [t('mbkUndoLine')], t('undo'))) || gone()) return; const say = (p: number): string => t('mbkUndoing', { p: num(Math.floor(p * 100)) }), wait = bar(say(0), 0); const mine = show('going', t('mbkTitle'), [wait.el]);
    const r = await undoBring(j.id, undefined, (p) => wait.set(say(p), p)).catch(() => null); toast(!r ? t('mbkBad') : r.back?.kept ? `${t('mbkUndone')} · ${counted(r.back.kept, 'mlStay1', 'mlStayN')}` : t('mbkUndone'), r ? 'info' : 'error', 5000); if (!gone() && mine === turn) start();
  }

  /* ---------- the page ---------- */
  const stepBack = (): boolean => { if (step === 'doubles' || step === 'each') { look(at); return true; } if (step === 'look' || step === 'reading') { start(); return true; } return false; };
  page.bar.querySelector('button')!.addEventListener('click', (e) => { if (stepBack()) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); const unBack = onBack(stepBack, 'drill', 'manga-backup'); host.append(input);
  // (A page put away and come back to: what is over is told among those brought in, and another file can be chosen.)
  window.addEventListener('kt:returned', () => { if (host.isConnected && (step === 'over' || step === 'start')) start(); }, { signal });
  // (A file let go anywhere on the page; the app's own field for links stays away from it.)
  let over1 = 0; const files = (e: DragEvent): boolean => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files') && (step === 'start' || step === 'over'); const hover = (on: boolean): void => { over1 = on ? over1 + 1 : Math.max(0, over1 - 1); host.classList.toggle('mbk-over', over1 > 0); };
  host.addEventListener('dragenter', (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); hover(true); }, { signal }); host.addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); e.stopPropagation(); } }, { signal }); host.addEventListener('dragleave', (e) => { if (!files(e)) return; e.stopPropagation(); hover(false); }, { signal });
  host.addEventListener('drop', (e) => { const f = files(e) ? e.dataTransfer!.files[0] : null; over1 = 0; host.classList.remove('mbk-over'); if (!f) return; e.preventDefault(); e.stopPropagation(); void read(f); }, { signal });
  // (One at a time: a file handed over while another comes in waits for its end, here or until the page is opened again.)
  const given = (): boolean => { const b = atWork(); if (b) { if (step !== 'going') watch(follow(b)); void b.end.then(() => { if (!gone()) given(); }); return true; } const f = takeBackup(); if (f) void read(f); return !!f; }; window.addEventListener('kt-manga-backup', given, { signal });
  // (A repository was added meanwhile: what has an extension now.)
  const extensions = (): void => { const l = held; if (l) void soon().then((s) => { if (!s || held !== l) return; l.here = new Set(s.map((x) => x.id)); for (const x of l.plan.sources) if (l.here.has(x.id)) x.state = 'here'; if (!gone() && step === 'look') look(body.scrollTop); }); }; window.addEventListener('kt-manga-repos', extensions, { signal });
  // (What may be seen changed: the file is looked at anew.)
  const off = onPolicyChange(() => { const l = held; if (l && ['look', 'doubles', 'each'].includes(step)) void read(l.file); });
  seen.open = true; if (held && held.profile !== activeProfile().id) hold(null);
  if (given()) { /* on it */ } else if (held) { hold(held); look(); extensions(); } else if (seen.last) over(seen.last); else start();
  return () => { stop.abort(); for (const x of offs) x(); off(); unBack(); seen.open = false; if (held) drop = window.setTimeout(() => { held = null; }, 15 * 60_000); page.end(); };
}

/** The extensions, when they can be had soon: the first time their engine may have to be fetched, or there is none. All of
 *  them: what comes from one for adults is known by it, and stays behind while the switch is off. */
async function soon(): Promise<EngineSource[] | null> { return Promise.race([engineReady().then((e) => e.sources()).catch(() => null), new Promise<null>((r) => { setTimeout(() => r(null), 20_000); })]); }

type Desk = { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }>; revealPath?(p: string): Promise<unknown> }; type Phone = { saveText?(o: { name: string; text: string; b64: string }): Promise<{ path: string }> };
const b64Of = (b: Blob): Promise<string> => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] ?? ''); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
/** Among the downloads: the app's folder there on a computer and a phone, wherever the browser puts it on the web. */
async function saveFile(file: Blob, name: string): Promise<{ path?: string; act?: { label: string; icon: string; run: () => void } } | null> {
  const d = (window as unknown as { kurokawaTools?: Desk }).kurokawaTools; if (d?.saveBytes) { const { path } = await d.saveBytes({ dir: '', name, b64: await b64Of(file) }); return { path, ...(d.revealPath ? { act: { label: t('showInFolder'), icon: 'folder', run: () => void d.revealPath!(path) } } : {}) }; }
  const p = ktPlugin() as unknown as Phone | null; if (p?.saveText) { const { path } = await p.saveText({ name, text: '', b64: await b64Of(file) }); return { path, ...(canShareFiles() ? { act: { label: t('share'), icon: 'share', run: () => void shareFiles([path]).catch(() => undefined) } } : {}) }; }
  (await import('../../capture/webkeep')).download(file, name); return {};
}
