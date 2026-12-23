// The first start's setup, in steps (phone, web and — after its own first-run screen, ui/firstrun.ts — the computer):
//   1. welcome: the interface's language and its look (system / light / dark);
//   (Android, when the native side offers it: the phone's videos — access asked with why, or «Continue without»: the
//   Videos tab asks again when opened. Never on a computer or the web);
//   2. the home: «Featured» (the hero turning over roomy rows) or «Simple» (compact rows, no hero) — library/homeLayout.ts
//      presets, for the TV & Movies and Anime homes;
//   3. subtitles and audio: the ordered subtitle languages (the same list as Settings, player/langRows.ts) and the audio
//      languages in the order tapped, with «Original language first»;
//   4. taste: up to five genres, which seed «Picked for you» (tv/tastePicks.ts) before there is any history;
//   5. done: what was chosen, and that all of it is in Settings.
// Shown once: «Start», the close button or Escape end it for good; a start in the middle of it (the app closed) shows it
// again. Never under a test driver or the self-test. Loaded only at a first start (main.ts asks while kt.onboard is not
// «done»), so it costs the start nothing after that.
import { h, icon } from './dom';
import { pushLayer } from './backstack';
import { brandIcon } from './brandIcon';
import { t, LANGS, getLang, setLangPref, onLangChange, localDigits, type Lang } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { presetOf, applyPreset, type HomePreset } from '../library/homeLayout';
import { tastePicks, setTastePicks, TASTE_MAX } from '../tv/tastePicks';
import { GENRES } from '../tv/cinemeta';
import { getPrefs, updatePrefs } from '../player/prefs';
import { LANG_ORDER, langLabel } from '../player/langPrefs';
import { subLangRows } from '../player/langRows';
import { ktPlugin, nativePlatform } from '../native';

export const ONBOARD = 'kt.onboard';
type Step = 'welcome' | 'access' | 'layout' | 'subs' | 'taste' | 'done';
type Access = 'idle' | 'busy' | 'granted' | 'partial' | 'denied';
type MediaPlug = { mediaAccess?(o: { ask?: boolean }): Promise<{ granted: boolean; partial?: boolean }> };
/** Marks of an install in use before this setup (a language chosen, an update check made, a Videos tab opened, a
 *  player's memory, the earlier phone welcome seen): such an install is never shown the setup, even with no settings
 *  stored yet. (Read when this module has loaded, a moment after the start: the first update check writes its mark
 *  seconds later, after the network — never before.) */
export const USED = ['kr.lang', 'kt.update.lastCheck', 'kt.welcome.done', 'kt.videos.tab', 'kt.player.memory', 'kt.firstrun.done'];
/** The audio languages offered as chips (the common ones the subtitle list also puts first). */
const AUDIO_LANGS = LANG_ORDER.slice(0, 12);

/** main.ts at a start while the setup is not done: shown on a fresh profile (`fresh`: no settings stored before this
 *  start) or one that left it half-way; an install that was in use before it existed is marked done without showing. */
export function startOnboarding(fresh: boolean): void {
  const w = window as unknown as { __KT_SELFTEST__?: unknown; __KTH_CHECK__?: unknown };
  if (w.__KT_SELFTEST__ || w.__KTH_CHECK__ || (typeof navigator !== 'undefined' && navigator.webdriver)) return;
  let st: string | null; try { st = localStorage.getItem(ONBOARD); } catch { return; }
  if (st === 'done') return;
  let used = false; try { used = USED.some((k) => localStorage.getItem(k) !== null); } catch { /* private mode */ }
  if (st !== 'open' && (!fresh || used)) { try { localStorage.setItem(ONBOARD, 'done'); } catch { /* private mode */ } return; }
  showOnboarding();
}

const genreName = (g: string): string => { const k = `tvGenre_${g.replace(/[^a-zA-Z]/g, '')}`; const v = t(k as 'tvFilm'); return v && v !== k ? v : g; };
const langName = (c: string): string => { const n = langLabel(c, getLang()); return n.name; };

/** The setup over whatever is under it; → its element. `afterFirstRun`: the computer's first-run screen took the
 *  language and the look already, so the welcome step is left out. */
export function showOnboarding(o: { afterFirstRun?: boolean } = {}): HTMLElement {
  document.querySelector('.onboard')?.remove();
  try { localStorage.setItem(ONBOARD, 'open'); } catch { /* private mode: shown again next time */ }
  const plug = nativePlatform() === 'android' ? ktPlugin() as unknown as MediaPlug | null : null;
  const steps: Step[] = [...(o.afterFirstRun ? [] : ['welcome' as const]), ...(plug?.mediaAccess ? ['access' as const] : []), 'layout', 'subs', 'taste', 'done'];
  let at = 0; let picks = tastePicks(); let access: Access = 'idle';
  const el = h('div', { class: 'onboard', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ob-title' });
  const finish = () => {
    try { localStorage.setItem(ONBOARD, 'done'); } catch { /* private mode */ }
    off(); unLayer(); listen(false); window.removeEventListener('keydown', onKey, true);
    el.classList.add('leaving'); setTimeout(() => el.remove(), 220);
  };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && el.isConnected && !document.querySelector('.sheet')) { e.preventDefault(); e.stopPropagation(); finish(); } };
  window.addEventListener('keydown', onKey, true);
  // (Back: the step before; on the first one it stays — the steps are shown once —, and leaves the app on a second press.)
  const unLayer = pushLayer({ kind: 'overlay', name: 'first steps', back: () => { if (!at) return 'end'; go(at - 1); return true; }, on: () => el.isConnected && !el.classList.contains('leaving') });
  const go = (i: number) => { at = Math.max(0, Math.min(steps.length - 1, i)); render(true); };

  /** Radio cards or chips: one of `opts` (`cls` their look). */
  const radios = <T extends string>(label: string, opts: [T, string, string?][], value: T, on: (v: T) => void, cls: string, dirAuto = false) =>
    h('div', { class: `ob-radios ${cls}`, role: 'radiogroup', 'aria-label': label }, ...opts.map(([id, text, sub]) =>
      h('button', { type: 'button', role: 'radio', class: 'ob-radio', 'data-v': id, 'aria-checked': String(id === value), dir: dirAuto ? 'auto' : undefined, onclick: () => on(id) },
        h('span', { class: 'ob-dot', 'aria-hidden': 'true' }), h('span', { class: 'ob-radio-text' }, h('b', null, text), sub ? h('small', null, sub) : null))));
  const field = (label: string, ...kids: (Node | null)[]) => h('div', { class: 'ob-field' }, h('span', { class: 'ob-label' }, label), ...kids);

  const welcome = (): Node[] => {
    const s = getSettings();
    return [h('div', { class: 'ob-hero' },
      h('div', { class: 'fr-badge ob-badge' }, h('img', { src: brandIcon() || 'icons/icon.svg', alt: '', 'data-brand': '' })),
      h('div', null, h('h1', { id: 'ob-title' }, t('frWelcome')), h('p', { class: 'ob-lead' }, t('obSub')))),
    field(t('language'), radios<Lang>(t('language'), LANGS.map(([c, n]) => [c, n]), getLang(), (v) => setLangPref(v), 'ob-chips ob-langs', true)),
    field(t('appearance'), radios<'system' | 'light' | 'dark'>(t('appearance'), [['system', t('uiSystem')], ['light', t('uiLight')], ['dark', t('uiDark')]], s.uiMode === 'light' || s.uiMode === 'dark' ? s.uiMode : 'system', (v) => { updateSettings({ uiMode: v }); render(); }, 'ob-chips'))];
  };
  const stateOf = (a: { granted?: boolean; partial?: boolean } | null | undefined): Access => a?.granted ? 'granted' : a?.partial ? 'partial' : 'denied';
  /** The system's question, answered in its own window: the plugin answers once that window is closed (a refusal
   *  included), so the step says so at once — «Allow access» again and «Continue without». */
  const ask = async () => {
    if (!plug?.mediaAccess) return;
    access = 'busy'; render();
    const a = await plug.mediaAccess({ ask: true }).catch(() => null);
    access = stateOf(a);
    if (el.isConnected) render();
  };
  /** Looked at again when the app is back in front (the system's window closed, or access changed in the phone's
   *  settings): a fallback for a plugin that answered before the window closed, or never. Never while that window
   *  is up (the page has no focus then). */
  const recheck = () => {
    if (!plug?.mediaAccess || !el.isConnected || document.visibilityState === 'hidden' || !document.hasFocus()) return;
    void plug.mediaAccess({}).then((a) => { const n = stateOf(a); if (n !== access && (access === 'busy' || n !== 'denied')) { access = n; if (el.isConnected) render(); } }).catch(() => undefined);
  };
  const seenAgain = () => setTimeout(recheck, 250);
  const listen = (on: boolean) => {
    const d = on ? document.addEventListener.bind(document) : document.removeEventListener.bind(document);
    const w = on ? window.addEventListener.bind(window) : window.removeEventListener.bind(window);
    d('visibilitychange', seenAgain); d('resume', seenAgain); w('focus', seenAgain); w('pageshow', seenAgain);
  };
  const accessStep = (): Node[] => {
    const ok = access === 'granted' || access === 'partial';
    const text = access === 'granted' ? t('welcomeAccessGranted') : access === 'partial' ? t('welcomeAccessPartial') : access === 'denied' ? t('welcomeAccessDenied') : access === 'busy' ? t('checking') : null;
    return [h('div', { class: 'ob-access-badge' + (ok ? ' ok' : ''), 'aria-hidden': 'true' }, icon(ok ? 'check' : 'film')),
      h('h1', { id: 'ob-title' }, t('welcomeAccessTitle')), h('p', { class: 'ob-lead' }, t('welcomeAccessBody')),
      h('div', { class: 'ob-access-box' + (ok ? ' ok' : ''), 'data-access': access, 'aria-live': 'polite' },
        h('span', { class: 'ob-access-ic', 'aria-hidden': 'true' }, icon(ok ? 'check' : 'folder')),
        h('p', { class: 'ob-access-what' }, h('b', null, t('obAccessWhat')), h('small', null, t('obAccessWhy'))),
        text ? h('p', { class: 'ob-access-state' }, text) : null,
        access === 'idle' || access === 'denied' ? h('button', { type: 'button', class: 'btn primary ob-grant', onclick: () => void ask() }, icon('check'), t('welcomeGrant')) : null)];
  };
  const layoutStep = (): Node[] => {
    const cur = presetOf() ?? 'featured';
    // (A small drawing of each home, made of boxes: no picture files.)
    const sketch = (p: HomePreset) => h('span', { class: `ob-sketch ob-sketch-${p}`, 'aria-hidden': 'true' }, ...(p === 'featured' ? [h('i', { class: 'ob-sk-hero' }), h('i', { class: 'ob-sk-row' }), h('i', { class: 'ob-sk-row' })] : [h('i', { class: 'ob-sk-row' }), h('i', { class: 'ob-sk-row' }), h('i', { class: 'ob-sk-row' }), h('i', { class: 'ob-sk-row' })]));
    const cards = radios<HomePreset>(t('obLayoutTitle'), [['featured', t('obFeatured'), t('obFeaturedHint')], ['simple', t('obSimple'), t('obSimpleHint')]], cur, (v) => { applyPreset(v); render(); }, 'ob-layouts');
    cards.querySelectorAll<HTMLElement>('.ob-radio').forEach((b) => { b.prepend(sketch(b.dataset.v as HomePreset)); const d = b.querySelector('.ob-dot'); if (d) b.querySelector('.ob-radio-text')?.prepend(d); });
    return [h('h1', { id: 'ob-title' }, t('obLayoutTitle')), h('p', { class: 'ob-lead' }, t('obLayoutLead')), cards];
  };
  const subsStep = (): Node[] => {
    const p = getPrefs(); const mine = p.audioLangs ?? [];
    const audio = h('div', { class: 'ob-chips ob-audio', role: 'group', 'aria-label': t('obAudioTitle') }, ...AUDIO_LANGS.map((c) => {
      const i = mine.indexOf(c);
      return h('button', { type: 'button', class: 'ob-chip', 'data-lang': c, 'aria-pressed': String(i >= 0), onclick: () => { const l = (getPrefs().audioLangs ?? []).filter((x) => x !== c); if (i < 0) l.push(c); updatePrefs({ audioLangs: l }); render(); } },
        i >= 0 ? h('span', { class: 'ob-num' }, localDigits(i + 1)) : null, h('span', { dir: 'auto' }, langName(c)));
    }));
    const orig = h('label', { class: 'row switch-row ob-orig' }, h('span', null, t('audioOriginal'), h('small', { class: 'src' }, t('audioOriginalHint'))),
      h('input', { type: 'checkbox', role: 'switch', checked: !!p.audioOriginal, onchange: (e: Event) => updatePrefs({ audioOriginal: (e.target as HTMLInputElement).checked }) }));
    return [h('h1', { id: 'ob-title' }, t('obSubsTitle')), h('p', { class: 'ob-lead' }, t('obSubsLead')), subLangRows(),
      field(t('obAudioTitle'), h('small', { class: 'ob-hint' }, t('obAudioHint')), audio), orig];
  };
  const tasteStep = (): Node[] => {
    const full = picks.length >= TASTE_MAX;
    const chips = h('div', { class: 'ob-chips ob-genres', role: 'group', 'aria-label': t('obTasteTitle') }, ...GENRES.movie.map((g) => {
      const on = picks.includes(g);
      return h('button', { type: 'button', class: 'ob-chip', 'data-genre': g, 'aria-pressed': String(on), disabled: !on && full, onclick: () => { picks = on ? picks.filter((x) => x !== g) : [...picks, g].slice(0, TASTE_MAX); setTastePicks(picks); render(); } },
        on ? icon('check') : null, h('span', null, genreName(g)));
    }));
    return [h('h1', { id: 'ob-title' }, t('obTasteTitle')), h('p', { class: 'ob-lead' }, t('obTasteLead')),
      h('p', { class: 'ob-count', 'aria-live': 'polite' }, t('obTasteCount', { n: localDigits(picks.length), max: localDigits(TASTE_MAX) })), chips];
  };
  const doneStep = (): Node[] => {
    const pr = presetOf(); const subs = (getSettings().subLangs ?? []).map(langName); const aud = (getPrefs().audioLangs ?? []).map(langName);
    const line = (ic: string, k: string, v: string) => h('li', null, h('span', { class: 'ob-sum-ic' }, icon(ic)), h('span', { class: 'ob-sum-k' }, k), h('span', { class: 'ob-sum-v', dir: 'auto' }, v));
    return [h('div', { class: 'ob-done-badge', 'aria-hidden': 'true' }, icon('check')), h('h1', { id: 'ob-title' }, t('obDoneTitle')), h('p', { class: 'ob-lead' }, t('obDoneLead')),
      h('ul', { class: 'ob-sum' },
        line('translate', t('language'), LANGS.find(([c]) => c === getLang())?.[1] ?? getLang()),
        steps.includes('access') ? line('film', t('welcomeAccessTitle'), access === 'granted' ? t('obAccessOn') : access === 'partial' ? t('obAccessPart') : t('obAccessOff')) : null,
        line('layout', t('obHomeLayout'), pr === 'simple' ? t('obSimple') : pr === 'featured' ? t('obFeatured') : t('obHomeOwn')),
        line('subtitles', t('obSubsShort'), subs.join(t('obListSep')) || t('obNone')),
        line('volume', t('obAudioTitle'), aud.join(t('obListSep')) || t('obNone')),
        line('heart', t('obGenres'), picks.map(genreName).join(t('obListSep')) || t('obNone')))];
  };

  const render = (moved = false) => {
    const step = steps[at]; const last = at === steps.length - 1;
    const optional = step === 'subs' || step === 'taste' || (step === 'access' && access !== 'granted' && access !== 'partial');
    const body = step === 'welcome' ? welcome() : step === 'access' ? accessStep() : step === 'layout' ? layoutStep() : step === 'subs' ? subsStep() : step === 'taste' ? tasteStep() : doneStep();
    const count = steps.length - 1; // (the last step is not one of the counted ones)
    const card = h('div', { class: `ob-card ob-${step}`, 'data-step': step },
      h('button', { type: 'button', class: 'icon-btn ob-close', 'aria-label': t('obSkipAll'), title: t('obSkipAll'), onclick: finish }, icon('close')),
      h('div', { class: 'ob-body' + (moved ? ' ob-in' : '') },
        !last ? h('span', { class: 'ob-kicker' }, t('obStep', { n: localDigits(at + 1), total: localDigits(count) })) : null, ...body),
      h('div', { class: 'ob-foot' },
        // (The dots go to their step, as Harbor's do; the last step is reached only through the others.)
        h('div', { class: 'ob-dots' }, ...steps.slice(0, count).map((_, i) => h('button', { type: 'button', class: 'ob-pipb', 'aria-label': t('obStepGo', { n: localDigits(i + 1) }), 'aria-current': i === at ? 'step' : undefined, onclick: () => { if (i !== at) go(i); } }, h('span', { class: 'ob-pip' + (i === at ? ' on' : i < at ? ' past' : '') })))),
        h('div', { class: 'ob-btns' },
          optional ? h('button', { type: 'button', class: 'btn text ob-skip', onclick: () => go(at + 1) }, step === 'access' ? t('welcomeSkip') : t('obSkip')) : null,
          at > 0 && !last ? h('button', { type: 'button', class: 'btn text ob-back', onclick: () => go(at - 1) }, t('obBack')) : null,
          last ? h('button', { type: 'button', class: 'btn primary ob-next ob-start', onclick: finish }, t('obStart'), icon('arrowRight'))
            : h('button', { type: 'button', class: 'btn primary ob-next', onclick: () => go(at + 1) }, step === 'welcome' ? t('obGetStarted') : t('obContinue'), icon('arrowRight')))));
    el.replaceChildren(card);
    if (moved) { card.querySelector('.ob-body')?.scrollTo?.(0, 0); requestAnimationFrame(() => (card.querySelector('.ob-next') as HTMLElement | null)?.focus({ preventScroll: true })); }
  };
  const off = onLangChange(() => render());
  render();
  document.body.append(el);
  // (Access given before — a replay from Settings, a start half-way —: said so at once on its step.)
  if (plug?.mediaAccess) listen(true);
  void plug?.mediaAccess?.({}).then((a) => { if (access === 'idle' && (a?.granted || a?.partial)) { access = a.granted ? 'granted' : 'partial'; if (el.isConnected) render(); } }).catch(() => undefined);
  requestAnimationFrame(() => (el.querySelector('.ob-next') as HTMLElement | null)?.focus({ preventScroll: true }));
  return el;
}
