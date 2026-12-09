// Download a season: a show with no batch yet fetched one release per episode (anime/seasonPack.ts does the reading
// and picking; this is its sheet). The release groups found with what each covers, the smart pick preselected or a
// group chosen by hand, HEVC and the quality, each episode's pick with another release a tap away, one «Download all».
// Groups are never named in advance: the ones found are shown as chips to add to the preferred order, each card says
// why it scores as it does, and the groups the reader took before are remembered (a few, forgettable).
// (Ported in part from Harbor, MIT: the season download's hint line (views/play-picker.tsx), its empty state with
// «Download episode by episode» (play-picker.tsx SeasonPackEmptyState), the result read after queueing — nothing
// pending, none queued, some — and its texts (views/play-picker/use-pick-handler.ts, picker-utils.ts).)
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { navigate } from '../router';
import type { Anime } from '../anilist';
import type { TorrentResult } from '../anime/providers';
import { titleOf } from './anime';
import { getPrefs } from '../player/prefs';
import * as SP from '../anime/seasonPack';
// (Its styles come with it, as text put in the page once: CSS imported from a lazy module would land in app.css.)
import css from '../styles/seasonpack.css' with { type: 'text' };
import type { PackOptions, PackShow, Analysis, SeasonPlan, PackRelease, PlanEntry, Flag, Codec, SeasonDownloadResult, ScoreNote, LineScore, LineInfo, GroupInfo } from '../anime/seasonPack';

const CODEC: Record<Codec, string> = { hevc: 'HEVC', avc: 'H.264', av1: 'AV1' };
const FLAG: Record<Flag, Parameters<typeof t>[0]> = { otherGroup: 'sdlFlagOtherGroup', otherLine: 'sdlFlagOtherLine', notHevc: 'sdlFlagNotHevc', otherResolution: 'sdlFlagOtherRes', manual: 'sdlFlagManual', fixed: 'sdlFlagFixed', otherVariant: 'sdlFlagVariant' };
const PC_GROUPS = 5;
const LEARN_MAX = 20;
type Key = Parameters<typeof t>[0];
// (The reason line: the notes a score gives, most telling first, at most four.)
const WHY: Partial<Record<ScoreNote, Key>> = { steady: 'sdlWhySteady', uneven: 'sdlWhyUneven', seeded: 'sdlWhySeeded', weak: 'sdlWhyWeak', dead: 'sdlWhyDead', small: 'sdlWhySmall', tiny: 'sdlWhyTiny', huge: 'sdlWhyHuge', bd: 'sdlWhyBd',
  weekly: 'sdlWhyWeekly', fast: 'sdlWhyFast', behind: 'sdlWhyBehind', multiSubs: 'sdlWhyMultiSubs', yourSubs: 'sdlWhyYourSubs', dual: 'sdlWhyDual', trusted: 'sdlWhyTrusted', learned: 'sdlWhyLearned' };
const WHY_ORDER: ScoreNote[] = ['tiny', 'dead', 'behind', 'learned', 'steady', 'uneven', 'seeded', 'weak', 'fast', 'weekly', 'multiSubs', 'yourSubs', 'dual', 'bd', 'small', 'huge', 'trusted'];
const n$ = (n: number) => localDigits(n, 'prose');
/** A release name, a group, a quality: left to right whichever way the line runs. */
const ltr = (s: string) => h('bdi', { dir: 'ltr' }, s);
const quality = (res: number[] | number, codecs: Codec[] | Codec) => [[res].flat().map((r) => `${r}p`).join('/'), [codecs].flat().map((c) => CODEC[c]).join('/')].filter(Boolean).join(' ');
const seeds = (n: number) => t('sdlSeeders', { n: n$(n) });
/** Facts joined with « · », each isolated so Latin and Arabic pieces keep their order. */
const facts = (...xs: (Node | string)[]): (Node | string)[] => xs.filter((x) => x !== '').flatMap((x, i) => [...(i ? [' · '] : []), typeof x === 'string' ? h('bdi', null, x) : x]);

export interface SeasonSheetOptions {
  /** «Download episode by episode»: the per-episode range download, when nothing covers the season. */
  oneByOne?: () => void;
  /** Told after episodes were handed over (the page redraws its rows). */
  onDone?: () => void;
}

export async function seasonPackSheet(a: Anime, so: SeasonSheetOptions = {}): Promise<void> {
  if (!document.getElementById('sp-css')) document.head.append(h('style', { id: 'sp-css' }, css as string));
  const sh = openSheet(`${titleOf(a)} · ${t('sdlTitle')}`, t('close'), { onClose: () => { search?.abort(); run?.abort(); } });
  sh.el.classList.add('sp-sheet');
  const named = { ...a, title: titleOf(a) } as Anime;
  const typedOf = (s: string) => s.split(/[,،、，]/).map((x) => x.trim()).filter(Boolean);
  const learnedKeys = () => Object.keys(getSettings().seasonLearned ?? {});
  const opts: PackOptions = { group: 'auto', hevc: false, perEpisode: {}, prefer: getSettings().seasonGroups ?? [], subLangs: getSettings().subLangs ?? [], audioLangs: (() => { try { return getPrefs().audioLangs ?? []; } catch { return []; } })(), learned: learnedKeys() };
  // (A group taken or picked by hand: remembered with when; the oldest dropped past LEARN_MAX.)
  const learn = (keys: string[]) => { const m = { ...(getSettings().seasonLearned ?? {}) }; const now = Date.now(); for (const k of keys) if (k && k !== 'auto') m[k] = now;
    updateSettings({ seasonLearned: Object.fromEntries(Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, LEARN_MAX)) }); opts.learned = learnedKeys(); };
  // (What picking each group would download: the size of its season's episodes not had yet.)
  let groupSize = new Map<string, number>(); let smartSize = 0;
  let show: PackShow | null = null; let pool: TorrentResult[] = []; let an: Analysis | null = null; let plan: SeasonPlan | null = null;
  let have = new Set<number>(); let done = 0; let total = 0; let searching = true; let cap = 500; let sources: SP.SourceTally[] = []; let none = false; let search: AbortController | null = null; let run: AbortController | null = null;
  let allGroups = false; let note = ''; let noteBad = false; let progress = '';
  const pc = () => document.documentElement.classList.contains('pc');
  const searchFn = SP.sourceSearch(a);
  // (Each source's count joined across searches; a failure kept until a later answer from it.)
  const tallyIn = (xs: SP.SourceTally[]) => { for (const x of xs) { const had = sources.find((y) => y.id === x.id); if (!had) sources.push({ ...x }); else { had.results += x.results; had.capped ||= x.capped; if (x.failed && !had.results) had.failed = x.failed; else if (had.results) delete had.failed; } } };
  const extras = () => [...(opts.hevc ? ['HEVC'] : []), ...(opts.group && opts.group !== 'auto' ? [opts.group] : []), ...(opts.prefer ?? [])];

  const todoSize = (p: SeasonPlan) => p.entries.filter((e) => !have.has(e.episode)).reduce((s, e) => s + (e.release.size || 0), 0);
  const replan = () => { if (show && an) { plan = SP.planSeason(show, an, opts); groupSize = new Map(plan.groups.map((g) => [g.key, todoSize(SP.planSeason(show!, an!, { ...opts, group: g.key, perEpisode: {} }))]));
    smartSize = todoSize(opts.group === 'auto' ? plan : SP.planSeason(show, an, { ...opts, group: 'auto', perEpisode: {} })); } draw(); if (!searching) for (const u of plan?.preferred?.unknown ?? []) void more(u); };
  const find = async () => {
    searching = true; done = 0; total = 0; note = ''; sources = []; const ac = search = new AbortController(); draw();
    try {
      show ??= await SP.packShowOf(a);
      for (const x of extras()) askedMore.add(x.toLowerCase());
      const r = await SP.gatherPool(show, { search: searchFn, cap, signal: ac.signal, onProgress: (d, n, ss) => { done = d; total = n; sources = ss.map((x) => ({ ...x })); draw(); } }, extras());
      pool = r.pool; sources = r.sources.map((x) => ({ ...x })); none = r.none;
      an = SP.analyze(show, pool);
      have = await import('../anime/epState').then((S) => S.haveEpisodes(a)).catch(() => new Set<number>());
    } catch { /* what was found */ }
    searching = false; search = null; if (!sh.el.isConnected) return; replan();
  };
  // (One more search through the same sources, once each: «<name> HEVC» when HEVC is first asked, «<group> <name>»
  // for a group chosen or typed that the pool does not have — what the episode searches did not reach.)
  const askedMore = new Set<string>();
  const more = async (what: string) => {
    if (!show || askedMore.has(what.toLowerCase())) return; askedMore.add(what.toLowerCase());
    while (searching) await new Promise((r) => setTimeout(r, 300));
    searching = true; done = 0; total = 1; const ac = search = new AbortController(); draw();
    try { const r = await SP.gatherPool(show, { search: searchFn, cap, signal: ac.signal, episodes: false }, [what], pool); pool = r.pool; tallyIn(r.sources); an = SP.analyze(show, pool); } catch { /* the pool as it was */ }
    searching = false; search = null; if (sh.el.isConnected) replan();
  };

  /* ---------- the parts ---------- */
  const status = () => searching
    ? h('div', { class: 'sp-status', role: 'status' }, h('span', { class: 'spinner tiny' }), h('span', { class: 'grow' }, total ? t('sdlSearchingN', { n: n$(done), m: n$(total) }) : t('sdlSearchingStart')),
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => search?.abort() }, t('stop')))
    : h('p', { class: 'sp-status src', role: 'status' }, t('sdlGroupsFound', { n: n$(plan?.groups.length ?? 0) }));
  // (Which sources were asked, how many releases each gave, which failed and why; «Show more» past the cap.)
  const sourceLine = () => sources.length ? h('div', { class: 'sp-sources' }, h('span', { class: 'sp-label' }, t('sdlSources')),
    ...sources.map((x) => h('span', { class: 'sp-src' + (x.failed && !x.results ? ' bad' : ''), 'data-source': x.id, title: x.failed ?? '' }, h('bdi', null, x.name), ' ',
      x.failed && !x.results ? t('sdlSourceFailed', { why: `\u2068${x.failed}\u2069` }) : `${n$(x.results)}${x.capped ? '+' : ''}`)),
    sources.some((x) => x.capped) && !searching ? h('button', { type: 'button', class: 'btn text small sp-more-src', onclick: () => { cap += 500; void find(); } }, t('sdlShowMore')) : null) : null;

  // (The reason line of a group's best line: its coverage, then the notes its score gives.)
  const reason = (sc: LineScore | undefined, l: LineInfo, cov: number, upTo: number) => {
    // (The card's own line already says a partial coverage: only «All n episodes» is repeated as a reason.)
    const out: string[] = cov >= upTo ? [t('sdlWhyAll', { n: n$(upTo) })] : [];
    for (const k of WHY_ORDER) if (sc?.notes.includes(k) && out.length < 3) out.push(t(WHY[k]!, { size: formatBytes(l.typicalSize) }));
    return out.join(' · ');
  };
  const groups = (p: SeasonPlan) => {
    const smart = opts.group === 'auto' ? p : SP.planSeason(show!, an!, { ...opts, group: 'auto', perEpisode: {} });
    const sp = smart.primary; const best = p.groups[0]?.key;
    const card = (key: string, on: boolean, name: Node, cov: number, meta: (Node | string)[][], extra = '', why = '') => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: 'sp-group' + (on ? ' on' : '') + extra + (cov >= p.upTo ? ' full' : ''), 'data-group': key,
      onclick: () => { if (opts.group === key) return; opts.group = key; opts.perEpisode = {}; if (key !== 'auto') learn([key]); replan(); } },
      h('span', { class: 'sp-g-name' }, name),
      h('span', { class: 'sp-g-cov' }, h('span', { class: 'sp-dot', 'aria-hidden': 'true' }), t('sdlCoverage', { n: n$(cov), m: n$(p.upTo) })),
      ...meta.map((m) => h('span', { class: 'sp-g-meta' }, ...facts(...m))), why ? h('span', { class: 'sp-g-reason' }, why) : null);
    // (The smart card names the line it took and the size of what it will download: «SubsPlease · 1080p H.264 · 13 GB in all».)
    const cards = [card('auto', opts.group === 'auto', h('span', null, icon('star'), t('sdlSmart')), sp?.covered.length ?? 0, sp ? [[ltr(sp.group)], [ltr(quality(sp.resolution, sp.codec)), smartSize ? t('sdlSeasonSize', { size: formatBytes(smartSize) }) : '']] : [], ' smart')];
    // (Why: the typed group it came from, or none of them releasing the show.)
    const why = smart.preferred; if (why && sp) cards[0].append(h('span', { class: 'sp-g-why' }, why.index === null ? t('sdlChoiceNone') : why.index < 3 ? t((['sdlChoice1', 'sdlChoice2', 'sdlChoice3'] as const)[why.index]) : t('sdlChoiceN', { n: n$(why.index + 1) })));
    const shown = pc() && !allGroups ? p.groups.filter((g, i) => i < PC_GROUPS || g.key === opts.group) : p.groups;
    for (const g of shown) { const { score, line } = SP.groupScore(g, p.scores); const size = groupSize.get(g.key) ?? 0;
      const c = card(g.key, opts.group === g.key, ltr(g.name), g.covered.length,
        [[ltr(quality(g.resolutions, g.codecs))], [size ? t('sdlSeasonSize', { size: formatBytes(size) }) : '', seeds(g.seeders.median)]], g.key === best ? ' best' : '', reason(score, line, g.covered.length, p.upTo));
      if (g.key === best) c.prepend(h('span', { class: 'sp-rec' }, icon('thumbUp'), t('sdlRecommended')));
      cards.push(c); }
    const more = pc() && p.groups.length > shown.length ? h('button', { type: 'button', class: 'btn text small sp-more', onclick: () => { allGroups = true; draw(); } }, t('sdlMoreGroups', { n: n$(p.groups.length - shown.length) })) : null;
    return h('div', { class: 'sp-groups' + (allGroups ? ' all' : ''), role: 'radiogroup', 'aria-label': t('sdlGroup') }, ...cards, more);
  };

  // (The preferred groups: typed once, kept for every show; each change re-picks after a pause in the typing.)
  let typing = 0;
  const field = h('input', { type: 'text', class: 'sp-prefer-in', dir: 'ltr', spellcheck: false, autocomplete: 'off', value: (opts.prefer ?? []).join(', '), 'aria-describedby': 'sp-prefer-hint',
    oninput: (e: Event) => { const v = (e.target as HTMLInputElement).value; clearTimeout(typing); typing = window.setTimeout(() => { opts.prefer = typedOf(v); updateSettings({ seasonGroups: opts.prefer }); replan(); }, 450); } }) as HTMLInputElement;
  const setPrefer = (xs: string[]) => { opts.prefer = xs; field.value = xs.join(', '); updateSettings({ seasonGroups: xs }); replan(); };
  // (The groups found for this show, best first: a tap adds one to the end of the order, a second tap takes it out.)
  const found = (p: SeasonPlan) => {
    const typed = opts.prefer ?? []; const learned = opts.learned ?? [];
    const has = (g: GroupInfo) => typed.findIndex((x) => SP.groupsMatching(x, [g]).length > 0);
    const chips = p.groups.slice(0, 12).map((g) => { const i = has(g); const was = learned.some((k) => g.keys.includes(k) || SP.sameGroupName(k, g.key));
      return h('button', { type: 'button', class: 'chip small sp-found-g' + (i >= 0 ? ' on' : ''), 'aria-pressed': String(i >= 0), 'data-group': g.key, title: was ? t('sdlWhyLearned') : '',
        onclick: () => setPrefer(i >= 0 ? typed.filter((_, j) => j !== i) : [...typed, g.name]) }, i >= 0 ? h('b', { class: 'sp-found-n' }, n$(i + 1)) : null, was ? icon('history') : null, ltr(g.name)); });
    return chips.length ? h('div', { class: 'sp-found', role: 'group', 'aria-label': t('sdlFoundGroups') }, h('small', { class: 'sp-found-label' }, t('sdlFoundGroups')), h('div', { class: 'chip-row sp-found-row' }, ...chips)) : null;
  };
  const prefer = (p: SeasonPlan) => {
    const unknown = p.preferred?.unknown ?? []; const learned = opts.learned ?? [];
    return h('div', { class: 'sp-prefer' }, h('div', { class: 'sp-prefer-head' }, h('label', { class: 'sp-label', for: 'sp-prefer-in' }, t('sdlPrefer')),
      learned.length ? h('button', { type: 'button', class: 'btn text small sp-forget', title: t('sdlLearnedN', { n: n$(learned.length) }), onclick: () => { updateSettings({ seasonLearned: {} }); opts.learned = []; toast(t('sdlForgot')); replan(); } }, icon('history'), t('sdlForget')) : null), field,
      h('small', { id: 'sp-prefer-hint', class: 'sp-prefer-hint' }, t('sdlPreferHint')),
      found(p),
      unknown.length && !searching ? h('small', { class: 'sp-prefer-unknown' }, t('sdlPreferUnknown'), ' ', h('bdi', { dir: 'ltr' }, unknown.join(', '))) : null);
  };
  field.id = 'sp-prefer-in';

  const controls = (p: SeasonPlan) => {
    const sw = h('input', { type: 'checkbox', role: 'switch', checked: !!opts.hevc, onchange: (e: Event) => { opts.hevc = (e.target as HTMLInputElement).checked; replan(); if (opts.hevc) void more('HEVC'); } });
    const res = [...new Set(p.lines.map((l) => l.resolution))].filter(Boolean).sort((x, y) => y - x);
    const chip = (v: number | undefined, label: Node | string) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(opts.resolution === v), class: 'chip small' + (opts.resolution === v ? ' on' : ''), onclick: () => { opts.resolution = v; replan(); } }, label);
    return h('div', { class: 'sp-controls' },
      h('label', { class: 'row switch-row sp-hevc' }, h('span', null, t('sdlHevc'), h('small', null, t('sdlHevcHint'))), sw),
      res.length > 1 ? h('div', { class: 'sp-res' }, h('span', { class: 'sp-label' }, t('sdlQuality')), h('div', { class: 'chip-row', role: 'radiogroup', 'aria-label': t('sdlQuality') }, chip(undefined, t('sdlAnyRes')), ...res.map((r) => chip(r, ltr(`${r}p`))))) : null);
  };

  const tags = (fl: Flag[], extra: Node[] = []) => fl.length || extra.length ? h('span', { class: 'sp-tags' }, ...extra, ...fl.map((f) => h('span', { class: 'sp-tag f-' + f }, t(FLAG[f])))) : null;
  const relMeta = (r: PackRelease) => facts(ltr(quality(r.resolution, r.codec)), r.size ? formatBytes(r.size) : '', seeds(r.seeders));

  const pickSheet = (e: PlanEntry, p: SeasonPlan) => {
    const ps = openSheet(t('sdlPickTitle', { n: n$(e.episode) }), t('close'), { stack: true }); ps.el.classList.add('sp-sheet', 'sp-pick');
    // (Every release of the episode from every source, group by group — the pick's group first —, each with its source.)
    const byGroup = new Map<string, PackRelease[]>(); for (const c of e.candidates) byGroup.set(c.groupKey, [...(byGroup.get(c.groupKey) ?? []), c]);
    ps.body.append(h('p', { class: 'sp-hint src' }, t('sdlPickCount', { n: n$(e.candidates.length), m: n$(byGroup.size) })));
    ps.body.append(h('div', { class: 'sp-cands', role: 'radiogroup', 'aria-label': t('sdlPickTitle', { n: n$(e.episode) }) }, ...[...byGroup.values()].flatMap((cs) => [h('h4', { class: 'sp-label sp-c-group' }, ltr(cs[0].group || '—')), ...cs.map((c) => {
      const fl: Flag[] = []; if (p.primary && c.groupKey !== p.primary.groupKey) fl.push('otherGroup'); else if (p.primary && c.line !== p.primary.key) fl.push('otherLine');
      if (opts.hevc && c.codec !== 'hevc') fl.push('notHevc'); if (c.version > 1) fl.push('fixed');
      const on = c.id === e.release.id;
      return h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), class: 'sp-cand' + (on ? ' on' : ''), 'data-id': c.id,
        onclick: () => { opts.perEpisode = { ...opts.perEpisode, [e.episode]: c.id }; ps.close(); replan(); } },
        h('span', { class: 'sp-c-head' }, h('b', null, ltr(c.group)), h('span', { class: 'sp-c-meta' }, ...relMeta(c))),
        h('span', { class: 'sp-c-title', dir: 'ltr' }, c.title), h('span', { class: 'sp-c-src' }, t('sdlFrom'), ' ', h('bdi', null, c.raw.provider)), tags(fl));
    })])));
  };

  const episodes = (p: SeasonPlan) => {
    const rows: [number, HTMLElement][] = p.entries.map((e) => {
      const had = have.has(e.episode);
      return [e.episode, h('div', { class: 'sp-ep' + (had ? ' had' : '') + (e.flags.includes('otherGroup') ? ' filled' : ''), 'data-ep': String(e.episode), title: e.release.title },
        h('span', { class: 'sp-ep-n' }, n$(e.episode)),
        h('span', { class: 'sp-ep-main' }, h('span', { class: 'sp-ep-rel' }, h('b', null, ltr(e.group)), h('span', { class: 'sp-ep-meta' }, ...relMeta(e.release))),
          tags(e.flags, had ? [h('span', { class: 'sp-tag f-have' }, t('downloaded'))] : [])),
        e.candidates.length > 1 ? h('button', { type: 'button', class: 'btn text small sp-change', 'aria-label': `${t('sdlChange')} · ${t('episodeN', { n: n$(e.episode) })}`, onclick: () => pickSheet(e, p) }, t('sdlChange')) : null)];
    });
    for (const m of p.missing) rows.push([m, h('div', { class: 'sp-ep missing', 'data-ep': String(m) }, h('span', { class: 'sp-ep-n' }, n$(m)), h('span', { class: 'sp-ep-main' }, h('span', { class: 'sp-ep-none' }, t('sdlNotFound'))))]);
    rows.sort((x, y) => x[0] - y[0]);
    return h('section', { class: 'sp-eps' }, h('h4', { class: 'sp-label' }, t('sdlPerEpisode')), h('div', { class: 'sp-ep-list' }, ...rows.map((r) => r[1])));
  };

  // (A season from more than one line, said plainly: «Episodes 1–9 from A, 10–12 from B».)
  const compose = (p: SeasonPlan) => {
    const runs = p.segments.slice(0, 5).map((x) => x.from === x.to ? t('sdlRunOne', { a: n$(x.from), group: `\u2068${x.group}\u2069` }) : t('sdlRun', { a: n$(x.from), b: n$(x.to), group: `\u2068${x.group}\u2069` }));
    return h('p', { class: 'sp-compose', role: 'note' }, icon('swap'), h('span', null, t('sdlCompose', { runs: runs.join(t('sdlListSep')) + (p.segments.length > 5 ? '…' : '') })));
  };
  const empty = () => none ? h('div', { class: 'sp-empty', role: 'status' }, icon('puzzle'), h('h4', null, t('sdlNoSources')), h('p', null, t('sdlNoSourcesHint')),
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn primary sp-addons', onclick: () => { sh.close(); navigate('/settings/addons'); } }, icon('puzzle'), t('sdlOpenAddons'))))
    : h('div', { class: 'sp-empty', role: 'status' }, icon('empty'), h('h4', null, t('sdlNone')), h('p', null, t('sdlNoneHint')),
    h('div', { class: 'row-actions' }, so.oneByOne ? h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); so.oneByOne!(); } }, icon('download'), t('sdlOneByOne')) : null,
      h('button', { type: 'button', class: 'btn tonal', onclick: () => void find() }, icon('refresh'), t('searchAgain'))));

  // (Harbor's reading of the result: nothing pending → nothing to do; none queued → an error; some → «Queued n of m».)
  const settle = (r: SeasonDownloadResult, aborted: boolean) => {
    if (!r.total) { toast(t('sdlAlready')); sh.close(); return; }
    if (!r.queued && !aborted) { note = t('sdlNoneQueued'); noteBad = true; draw(); return; }
    so.onDone?.();
    if (r.queued < r.total) { note = t('sdlPartial', { n: n$(r.queued), m: n$(r.total) }); noteBad = r.failed > 0; draw(); return; }
    toast(t('autoRangeDone', { n: n$(r.queued) })); sh.close();
  };
  const start = async (batch: boolean | 'plus') => {
    if (run) { run.abort(); return; }
    if (!plan) return; const p = plan; run = new AbortController(); note = ''; progress = ''; draw();
    const each = (only?: number[]) => SP.downloadPlan(named, p, { signal: run!.signal, ...(only ? { only } : {}), onProgress: (d, n) => { progress = t('sdlAdding', { n: n$(d), m: n$(n) }); draw(); } });
    let r: SeasonDownloadResult;
    try {
      if (batch === 'plus' && p.batchPlus) { const b = await SP.downloadBatch(named, p.batchPlus.batch, p.batchPlus.batch.to!); const s = await each(p.batchPlus.singles);
        r = { total: b.total + s.total, queued: b.queued + s.queued, failed: b.failed + s.failed, skipped: b.skipped + s.skipped }; }
      else r = batch && p.batch ? await SP.downloadBatch(named, p.batch, p.upTo) : await each();
    } catch { r = { total: 1, queued: 0, failed: 1, skipped: 0 }; }
    // (What was taken is learned: the batch's group, else every group a run of episodes came from or one picked by hand.)
    if (r.queued) learn(batch === 'plus' && p.batchPlus ? [p.batchPlus.batch.groupKey, ...p.segments.filter((x) => x.from > p.batchPlus!.batch.to!).map((x) => x.groupKey)] : batch && p.batch ? [p.batch.groupKey]
      : [...p.segments.filter((x) => x.to - x.from >= 2 || x.groupKey === p.primary?.groupKey).map((x) => x.groupKey), ...p.entries.filter((e) => e.flags.includes('manual')).map((e) => e.release.groupKey)]);
    const aborted = run.signal.aborted; run = null; progress = ''; if (sh.el.isConnected) settle(r, aborted);
  };

  /* ---------- the sheet ---------- */
  function draw() {
    if (!sh.el.isConnected) return;
    const p = plan; const top = sh.body.scrollTop;
    const parts: (Node | null)[] = [h('p', { class: 'sp-hint src' }, t('sdlHint')), status(), sourceLine()];
    if (p && p.entries.length) {
      parts.push(groups(p), prefer(p), controls(p));
      if (p.segments.length > 1) parts.push(compose(p));
      if (p.batch) parts.push(h('div', { class: 'sp-batch' }, h('span', { class: 'grow' }, t('sdlBatchOffer', { group: p.batch.group, n: n$(p.upTo), size: formatBytes(p.batch.size) })),
        h('button', { type: 'button', class: 'btn text small', disabled: !!run, onclick: () => void start(true) }, t('sdlTakeBatch'))));
      else if (p.batchPlus) { const bp = p.batchPlus; parts.push(h('div', { class: 'sp-batch sp-batch-plus' }, h('span', { class: 'grow' }, t('sdlBatchPlus', { group: bp.batch.group, n: n$(bp.batch.to!), m: n$(bp.singles.length), size: formatBytes(bp.size) })),
        h('button', { type: 'button', class: 'btn text small', disabled: !!run, onclick: () => void start('plus') }, t('sdlTakeBatchPlus')))); }
      parts.push(episodes(p));
    } else if (!searching) parts.push(empty());
    const focused = document.activeElement === field; const sel = [field.selectionStart, field.selectionEnd] as const;
    sh.body.replaceChildren(...parts.filter((x): x is Node => !!x)); sh.body.scrollTop = top;
    if (focused && field.isConnected) { field.focus({ preventScroll: true }); try { field.setSelectionRange(sel[0], sel[1]); } catch { /* none */ } }
    const todo = p ? p.entries.filter((e) => !have.has(e.episode)) : [];
    const size = todo.reduce((s, e) => s + (e.release.size || 0), 0);
    const go = h('button', { type: 'button', class: 'btn primary sp-go', disabled: !run && (searching || !todo.length) }, run ? icon('stop') : icon('download'), run ? t('stop') : todo.length || !p?.entries.length ? t('sdlDownloadAll') : t('sdlAllHave'));
    go.addEventListener('click', () => void start(false));
    const line = progress || note;
    sh.actions.replaceChildren(...(p && p.entries.length ? [
      h('span', { class: 'sp-total grow', role: 'status' }, line ? h('span', { class: 'sp-note' + (noteBad ? ' bad' : '') }, line) : t('sdlTotal', { n: n$(todo.length), size: formatBytes(size) })), go] : searching ? [h('span', { class: 'grow' }), go] : []));
  }
  draw();
  await find();
}
