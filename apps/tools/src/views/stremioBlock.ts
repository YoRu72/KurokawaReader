// Settings → Sync → Stremio (loaded with the card, views/syncCard.ts): the profile's own Stremio account. Signed out:
// its email and password (masked, a button shows it; sent to Stremio only, never kept) and «Sign in». Signed in: the
// account, the last sync and its result line, «Sync now», the one error with «Try again», «Add-ons from Stremio» (a sheet
// of the account's add-ons, each with a switch, to install here), «Sign out», and the switches of what goes each way.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import * as S from '../sync/stremio';

/** What was typed (kept while the card redraws; the password only until signed in). */
let email = ''; let password = ''; let busy = false; let ended = '';

const sw = (label: string, on: boolean, set: (v: boolean) => void, cls: string, hint?: string): HTMLElement =>
  h('label', { class: `row switch-row ${cls}` }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const when = (at: number): string => new Date(at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const NAME = 'Stremio';
export function errText(why: string): string {
  if (why === 'login') return t('stremioErrLogin');
  const k = `syncErr_${why}` as 'syncErr_offline'; return t(k in { syncErr_offline: 1, syncErr_auth: 1, syncErr_server: 1, syncErr_bad: 1 } ? k : 'syncErr_bad', { name: NAME });
}
const colName = (): string => t('syncFromCol', { name: NAME });

async function syncOnce(redraw: () => void): Promise<void> { try { await S.syncNow({ colName: colName() }); } catch { /* kept as the block's error */ } redraw(); }

async function signIn(redraw: () => void): Promise<void> {
  busy = true; ended = ''; redraw();
  try { const name = await S.signIn(email, password); password = ''; toast(t('syncSignedInAs', { name })); void syncOnce(redraw); }
  catch (e) { ended = errText(e instanceof S.StremioError ? e.why : 'bad'); }
  busy = false; redraw();
}

/** The account's add-ons, each with a switch (those already here shown as such), installed with «Add». */
export async function addonsSheet(): Promise<void> {
  const sh = openSheet(t('stremioAddons'), t('cancel')); sh.el.classList.add('stremio-addons-sheet');
  sh.body.append(h('p', { class: 'hint' }, t('stremioLoading')));
  let list: Awaited<ReturnType<typeof S.addons>>;
  try { list = await S.addons(); } catch (e) { sh.body.replaceChildren(h('p', { class: 'sync-error-line', role: 'alert' }, icon('alert'), h('span', null, errText(e instanceof S.StremioError ? e.why : 'bad')))); return; }
  const { providers, installRepo } = await import('../anime/providers');
  const mine = new Set((await providers()).flatMap((p) => [p.repo, p.code && `${p.code}/manifest.json${p.query ?? ''}`]).filter(Boolean) as string[]);
  const pick = new Set(list.filter((a) => !mine.has(a.url) && !a.official).map((a) => a.url));
  const go = h('button', { type: 'button', class: 'btn primary stremio-add' }) as HTMLButtonElement;
  const label = () => { go.replaceChildren(icon('plus'), t('stremioAddN', { n: localDigits(pick.size) })); go.disabled = !pick.size; };
  sh.body.replaceChildren(
    h('p', { class: 'hint' }, list.length ? t('stremioAddonsHint') : t('stremioAddonsNone')),
    ...list.map((a) => {
      const have = mine.has(a.url);
      const row = sw(a.name, have || pick.has(a.url), (v) => { if (v) pick.add(a.url); else pick.delete(a.url); label(); }, 'stremio-addon', have ? t('stremioInstalled') : a.official ? `${a.host} · ${t('stremioBuiltIn')}` : a.host);
      if (have) (row.querySelector('input') as HTMLInputElement).disabled = true;
      row.dataset.url = a.url; return row;
    }));
  label();
  go.onclick = async () => {
    go.disabled = true; let n = 0; const bad: string[] = [];
    for (const u of pick) { try { await installRepo(u); n++; } catch { bad.push(new URL(u).host); } }
    sh.close(); toast(bad.length ? t('stremioAddedSome', { n: localDigits(n), m: localDigits(bad.length) }) : t('stremioAdded', { n: localDigits(n) }), bad.length ? 'error' : undefined, bad.length ? 6000 : undefined);
  };
  sh.actions.append(go);
}

export function stremioBlock(redraw: () => void): HTMLElement {
  const tk = S.tok(); const st = S.state();
  const kids: (Node | null)[] = [h('div', { class: 'sync-head' }, h('h4', null, NAME), h('span', { class: 'sync-beta' }, t('syncBeta')))];
  if (!tk) {
    const btn = h('button', { type: 'button', class: 'btn primary sync-signin stremio-signin', onclick: () => void signIn(redraw) }, icon('user'), busy ? t('stremioSigningIn') : t('syncSignIn')) as HTMLButtonElement;
    const ready = () => { btn.disabled = busy || !/\S@\S/.test(email) || !password; };
    const mail = h('input', { type: 'email', class: 'stremio-email', dir: 'ltr', value: email, autocomplete: 'username', spellcheck: 'false', 'aria-label': t('stremioEmail'), oninput: () => { email = mail.value.trim(); ready(); } }) as HTMLInputElement;
    const pass = h('input', { type: 'password', class: 'stremio-pass', dir: 'ltr', value: password, autocomplete: 'current-password', 'aria-label': t('stremioPassword'), oninput: () => { password = pass.value; ready(); }, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !btn.disabled) void signIn(redraw); } }) as HTMLInputElement;
    const eye: HTMLButtonElement = iconButton('eye', t('syncReveal'), () => { const show = pass.type === 'password'; pass.type = show ? 'text' : 'password'; eye.replaceChildren(icon(show ? 'eyeOff' : 'eye')); eye.setAttribute('aria-label', t(show ? 'syncHide' : 'syncReveal')); eye.title = t(show ? 'syncHide' : 'syncReveal'); eye.setAttribute('aria-pressed', String(show)); });
    eye.classList.add('sync-eye'); eye.setAttribute('aria-pressed', 'false'); ready();
    kids.push(
      h('p', { class: 'hint stremio-hint' }, t('stremioHint')),
      h('label', { class: 'field sync-field' }, h('span', { class: 'label' }, t('stremioEmail')), h('div', { class: 'sync-secret-row' }, mail)),
      h('label', { class: 'field sync-field' }, h('span', { class: 'label' }, t('stremioPassword')), h('div', { class: 'sync-secret-row' }, pass, eye)),
      h('div', { class: 'row-actions sync-btns' }, btn),
      ended ? h('p', { class: 'sync-error-line', role: 'status' }, icon('alert'), h('span', null, ended)) : null);
  } else {
    const run = S.syncing();
    kids.push(h('div', { class: 'track-user sync-user' }, icon('user'), h('span', { class: 'grow', dir: 'auto' }, t('syncSignedInAs', { name: tk.name }))));
    const waiting = Object.keys(S.queued()).length;
    kids.push(h('div', { class: 'sync-status', role: 'status', 'aria-live': 'polite' },
      h('p', { class: 'sync-last' }, run ? t('syncing') : st.last ? t('syncLast', { when: when(st.last.at) }) : t('syncNever')),
      st.last && !run ? h('p', { class: 'sync-result' }, t('syncResult', { b: localDigits(st.last.result.brought), s: localDigits(st.last.result.sent), k: localDigits(st.last.result.skipped) })) : null,
      waiting ? h('p', { class: 'hint sync-line' }, t('stremioWaiting', { n: localDigits(waiting) })) : null));
    if (st.error && !run) kids.push(h('div', { class: 'sync-error', role: 'alert' }, icon('alert'), h('span', { class: 'grow' }, errText(st.error.why)), h('button', { type: 'button', class: 'btn tonal small sync-retry', onclick: () => void syncOnce(redraw) }, icon('refresh'), t('syncTryAgain'))));
    kids.push(h('div', { class: 'row-actions sync-btns' },
      h('button', { type: 'button', class: 'btn tonal sync-now', disabled: run, onclick: () => void syncOnce(redraw) }, icon('refresh'), run ? t('syncing') : t('syncNow')),
      h('button', { type: 'button', class: 'btn tonal stremio-addons', onclick: () => void addonsSheet() }, icon('puzzle'), t('stremioAddonsBtn'))),
    h('div', { class: 'row-actions sync-btns' },
      h('button', { type: 'button', class: 'btn tonal sync-out', onclick: async () => { await S.signOut(); toast(t('syncSignedOut', { name: NAME })); redraw(); } }, icon('close'), t('syncSignOut'))));
    const p = st.prefs; const set = (x: Partial<S.Prefs>) => S.setPrefs(x);
    kids.push(
      sw(t('syncHistory'), p.history, (v) => set({ history: v }), 'stremio-sw-history', t('syncHistoryHint')),
      sw(t('stremioPush'), p.push, (v) => set({ push: v }), 'stremio-sw-push', t('stremioPushHint')),
      sw(t('stremioCw'), p.cw, (v) => set({ cw: v }), 'stremio-sw-cw', t('stremioCwHint')),
      sw(t('stremioLibrary'), p.library, (v) => set({ library: v }), 'stremio-sw-library', t('syncWatchlistHint', { name: colName() })));
  }
  return h('div', { class: 'sync-svc', 'data-svc': 'stremio' }, ...kids);
}
