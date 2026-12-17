// Settings → Sync (Beta): the tracking services the user signs into, one block each. The owner's own application's
// values (masked, a button shows them; kept on this device only), sign-in by a short code typed on the service's own
// page (never a password here), the account, the last sync and its result line, «Sync now», the one error with «Try
// again», the switches, and the profile's choice for rewatches. Each profile signs in to its own account.
import { h, icon, iconButton, toast } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { openExternal } from '../native';
import { SERVICES, type SvcId } from '../sync/types';
import * as store from '../sync/store';
import type { SignIn } from '../sync/device';
import { trakt } from '../sync/trakt';
import { simkl } from '../sync/simkl';

const DEFS = { trakt, simkl } as const;
/** Sign-ins under way (kept while Settings redraws). */
const active = new Map<SvcId, { sign: SignIn; until: number }>();
/** The last sign-in's end, said once under the button. */
const ended = new Map<SvcId, string>();
const busy = new Set<SvcId>();

const sw = (label: string, on: boolean, set: (v: boolean) => void, cls: string, hint?: string, disabled = false): HTMLElement =>
  h('label', { class: `row switch-row ${cls}` }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, disabled, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

/** A masked field with a button that shows it (the value saved when it is left). */
function secretField(label: string, value: string, cls: string, save: (v: string) => void, onType: (v: string) => void): HTMLElement {
  const inp = h('input', { type: 'password', class: `sync-secret ${cls}`, dir: 'ltr', value, autocomplete: 'off', spellcheck: 'false', 'aria-label': label, oninput: () => onType(inp.value.trim()), onchange: () => save(inp.value.trim()) }) as HTMLInputElement;
  const eye: HTMLButtonElement = iconButton('eye', t('syncReveal'), () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; eye.replaceChildren(icon(show ? 'eyeOff' : 'eye')); eye.setAttribute('aria-label', t(show ? 'syncHide' : 'syncReveal')); eye.title = t(show ? 'syncHide' : 'syncReveal'); eye.setAttribute('aria-pressed', String(show)); });
  eye.classList.add('sync-eye'); eye.setAttribute('aria-pressed', 'false');
  return h('label', { class: 'field sync-field' }, h('span', { class: 'label' }, label), h('div', { class: 'sync-secret-row' }, inp, eye));
}

const when = (at: number): string => new Date(at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
function errText(name: string, why: string): string {
  const [k, n] = why.split(':');
  if (k === 'busy') return n ? t('syncErr_busy', { name, n: localDigits(n) }) : t('syncErr_busyNow', { name });
  const key = `syncErr_${k}` as 'syncErr_offline'; return t(key in { syncErr_offline: 1, syncErr_auth: 1, syncErr_server: 1, syncErr_bad: 1, syncErr_creds: 1 } ? key : 'syncErr_bad', { name });
}
function lineText(text: string): string {
  const [k, n] = text.split(':');
  const key = ({ queued: 'syncLine_queued', dropped: 'syncLine_dropped', flushed: 'syncLine_flushed', failed: 'syncLine_failed', auth: 'syncLine_auth' } as const)[k as 'queued'];
  return key ? t(key, { n: localDigits(n ?? '0') }) : '';
}

async function startSignIn(svc: SvcId, redraw: () => void): Promise<void> {
  const def = DEFS[svc]; ended.delete(svc); busy.add(svc); redraw();
  const [{ signIn }, { SyncError }] = await Promise.all([import('../sync/device'), import('../sync/net')]);
  let sign: SignIn;
  try { sign = await signIn(def); }
  catch (e) { busy.delete(svc); ended.set(svc, errText(def.name, e instanceof SyncError ? e.why : 'bad')); redraw(); return; }
  busy.delete(svc); active.set(svc, { sign, until: Date.now() + sign.start.expiresIn * 1000 }); redraw();
  const end = await sign.done; active.delete(svc);
  if (end.end === 'ok') { toast(end.name ? t('syncSignedInAs', { name: end.name }) : t('syncSignedIn')); void syncOnce(svc, redraw); }
  else if (end.end !== 'cancelled') ended.set(svc, end.end === 'failed' ? t('syncEnd_failed', { why: end.why ?? '' }) : end.end === 'denied' ? t('syncEnd_denied', { name: def.name }) : t('syncEnd_expired'));
  redraw();
}
async function syncOnce(svc: SvcId, redraw: () => void): Promise<void> {
  const { syncNow } = await import('../sync/run');
  const p = syncNow(svc, { colName: (name) => t('syncFromCol', { name }) }); redraw();
  try { await p; } catch { /* kept as the card's error */ }
  redraw();
}

function serviceBlock(svc: SvcId, redraw: () => void, syncing: (s: SvcId) => boolean): HTMLElement {
  const def = DEFS[svc]; const c = store.creds(svc); const tk = store.tok(svc); const st = store.state(svc);
  const head = h('div', { class: 'sync-head' }, h('h4', null, def.name), h('span', { class: 'sync-beta' }, t('syncBeta')));
  let typedId = c.id, typedSecret = c.secret;
  const ready = () => !!typedId && (!def.needsSecret || !!typedSecret);
  const needLine = h('p', { class: 'hint sync-need' }, !typedId ? t('syncNeedId') : t('syncNeedSecret'));
  const signBtn = h('button', { type: 'button', class: 'btn primary sync-signin', disabled: !ready() || busy.has(svc), onclick: () => void startSignIn(svc, redraw) }, icon('user'), t('syncSignIn')) as HTMLButtonElement;
  const typed = () => { signBtn.disabled = !ready() || busy.has(svc); needLine.hidden = ready(); needLine.textContent = !typedId ? t('syncNeedId') : t('syncNeedSecret'); };
  needLine.hidden = ready();
  const app = [
    secretField(t('syncClientId'), c.id, 'sync-id', (v) => store.setCreds(svc, { id: v }, true), (v) => { typedId = v; typed(); }),
    def.needsSecret ? secretField(t('syncClientSecret'), c.secret, 'sync-sec', (v) => store.setCreds(svc, { secret: v }, true), (v) => { typedSecret = v; typed(); }) : null,
    h('p', { class: 'hint sync-app-hint' }, t('syncAppHint', { site: def.appsPage.replace(/^https:\/\//, '').replace(/\/$/, '') })),
  ];
  const kids: (Node | null)[] = [head];
  if (!tk) {
    kids.push(...app);
    const a = active.get(svc);
    if (a) {
      const s = a.sign.start;
      kids.push(h('div', { class: 'sync-code', role: 'group', 'aria-label': t('syncSignIn') },
        h('p', null, t('syncCodeIntro', { url: `\u2068${s.url}\u2069` })),
        h('code', { class: 'sync-user-code', dir: 'ltr' }, s.user),
        h('p', { class: 'hint sync-wait' }, t('syncWaiting')), h('p', { class: 'hint sync-left' }, t('syncCodeLeft', { n: localDigits(Math.max(1, Math.round((a.until - Date.now()) / 60000))) })),
        h('div', { class: 'row-actions sync-btns' },
          h('button', { type: 'button', class: 'btn tonal sync-copy', onclick: () => void navigator.clipboard?.writeText(s.user).then(() => toast(t('copied')), () => undefined) }, icon('copy'), t('syncCopyCode')),
          h('button', { type: 'button', class: 'btn tonal sync-open', onclick: () => void openExternal(s.url) }, icon('external'), t('syncOpen')),
          h('button', { type: 'button', class: 'btn text sync-cancel', onclick: () => a.sign.cancel() }, icon('close'), t('syncCancel')))));
    } else {
      kids.push(h('div', { class: 'row-actions sync-btns' }, signBtn), needLine);
      const e = ended.get(svc); if (e) kids.push(h('p', { class: 'sync-error-line', role: 'status' }, icon('alert'), h('span', null, e)));
    }
  } else {
    const run = syncing(svc);
    kids.push(h('div', { class: 'track-user sync-user' }, icon('user'), h('span', { class: 'grow', dir: 'auto' }, tk.name ? t('syncSignedInAs', { name: tk.name }) : t('syncSignedIn'))));
    const status = h('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' },
      h('p', { class: 'sync-last' }, run ? t('syncing') : st.last ? t('syncLast', { when: when(st.last.at) }) : t('syncNever')),
      st.last && !run ? h('p', { class: 'sync-result' }, t('syncResult', { b: localDigits(st.last.result.brought), s: localDigits(st.last.result.sent), k: localDigits(st.last.result.skipped) })) : null,
      st.line && lineText(st.line.text) ? h('p', { class: 'hint sync-line' }, lineText(st.line.text)) : null);
    kids.push(status);
    if (st.error && !run) kids.push(h('div', { class: 'sync-error', role: 'alert' }, icon('alert'), h('span', { class: 'grow' }, errText(def.name, st.error.why)), h('button', { type: 'button', class: 'btn tonal small sync-retry', onclick: () => void syncOnce(svc, redraw) }, icon('refresh'), t('syncTryAgain'))));
    kids.push(h('div', { class: 'row-actions sync-btns' },
      h('button', { type: 'button', class: 'btn tonal sync-now', disabled: run, onclick: () => void syncOnce(svc, redraw) }, icon('refresh'), run ? t('syncing') : t('syncNow')),
      h('button', { type: 'button', class: 'btn tonal sync-out', onclick: async () => { const { signOut } = await import('../sync/device'); await signOut(def, () => store.forget(svc)); toast(t('syncSignedOut', { name: def.name })); redraw(); } }, icon('close'), t('syncSignOut'))));
    // (Beyond the sync: Trakt's own lists brought into Collections; Simkl's lists by status and the profile's numbers.)
    kids.push(h('div', { class: 'row-actions sync-btns sync-more' }, svc === 'trakt'
      ? h('button', { type: 'button', class: 'btn tonal sync-lists', onclick: async (ev: Event) => { const b = ev.currentTarget as HTMLButtonElement; b.disabled = true;
        try { const r = await (await import('../sync/listsImport')).importTraktLists(); toast(r.lists ? t('trkListsDone', { n: localDigits(r.lists), m: localDigits(r.added) }) : t('trkListsNone')); }
        catch (e) { toast(errText(def.name, (e as { why?: string }).why ?? 'bad'), 'error', 5000); } finally { b.disabled = false; } } }, icon('list'), t('trkLists'))
      : h('button', { type: 'button', class: 'btn tonal sync-sk-lists', onclick: () => void import('./simklLists').then((m) => m.simklListsSheet()) }, icon('list'), t('skLists'))));
    const p = st.prefs; const set = (x: Partial<store.Prefs>) => store.setPrefs(svc, x);
    kids.push(
      sw(t('syncScrobble'), p.scrobble, (v) => set({ scrobble: v }), 'sync-sw-scrobble', t('syncScrobbleHint')),
      sw(t('syncHistory'), p.history, (v) => set({ history: v }), 'sync-sw-history', t('syncHistoryHint')),
      sw(t('syncWatchlist'), p.watchlist, (v) => set({ watchlist: v }), 'sync-sw-watchlist', t('syncWatchlistHint', { name: t('syncFromCol', { name: def.name }) })),
      sw(t('syncWatchlistPush'), p.watchlistPush, (v) => set({ watchlistPush: v }), 'sync-sw-wlpush'),
      sw(t('syncResume'), p.resume, (v) => set({ resume: v }), 'sync-sw-resume', t('syncResumeHint')),
      h('details', { class: 'sync-app' }, h('summary', null, t('syncApp')), ...app));
  }
  return h('div', { class: 'sync-svc', 'data-svc': svc }, ...kids);
}

/** The card (id «sync»); it redraws itself when a service's state changes. */
export function syncCard(card: (id: string, title: string, ...kids: (Node | null)[]) => HTMLElement): HTMLElement {
  const inner = h('div', { class: 'sync-body' });
  let syncing: (s: SvcId) => boolean = () => false;
  // (The Stremio account, a module of its own: a place kept for it until it is here.)
  let stremio: ((redraw: () => void) => HTMLElement) | null = null;
  const draw = () => {
    inner.replaceChildren(
      h('p', { class: 'hint sync-hint' }, t('syncHint')),
      ...SERVICES.map((s) => serviceBlock(s, draw, syncing)),
      stremio ? stremio(draw) : h('div', { class: 'sync-svc', 'data-svc': 'stremio', 'aria-busy': 'true' }),
      h('div', { class: 'sync-all' }, sw(t('syncRewatch'), store.rewatchNew(), (v) => store.setRewatchNew(v), 'sync-sw-rewatch', t('syncRewatchHint'))));
  };
  void import('../sync/run').then((m) => { syncing = m.syncing; });
  void import('./stremioBlock').then((m) => { stremio = m.stremioBlock; if (el.isConnected) now(); else draw(); });
  const el = card('sync', t('syncTitle'), inner);
  // (Redrawn on a change, unless a field of it is being typed in: then when it is left.)
  let seen = false; let off: (() => void) | null = null;
  const later = () => setTimeout(now, 0);
  const now = () => { if (!el.isConnected) { if (seen) { off?.(); off = null; } return; } seen = true; if (el.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'checkbox') { document.activeElement.addEventListener('blur', () => queueMicrotask(draw), { once: true }); return; } draw(); };
  off = store.onSync(later);
  draw();
  return el;
}
