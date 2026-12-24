// Settings → Updates and notifications: the list of notices, whether the system lets the app notify at all, a switch for
// each kind, once a day, the quiet hours, what may be seen on the lock screen; then what the app looks for by itself
// (checksCard.ts), what a phone does while the app is closed, and the rest. Loaded with the card; Discord and Telegram
// (webhookRows.ts) follow below it.
import { t } from '../i18n';
import type { Strings } from '../i18n/en';
import { access, notePrefs, onNotePrefs, onTold, openSystem, sendTest, setNotePrefs, wantAccess, type Kind } from '../notify/notify';
import { out } from '../notify/out';
import { getSettings } from '../settings';
import { h, icon, toast } from '../ui/dom';
import { checkRows, near } from './checksCard';
import { noticeStyle } from './noticeStyle';
import { freshCount } from './noticesBadge';

type Key = keyof Strings;
const row = (label: string, control: Node, hint?: string, cls = ''): HTMLElement => h('div', { class: `row ${cls}`.trim() }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);
const sw = (id: string, label: string, on: boolean, set: (on: boolean) => void, hint?: string): HTMLElement => h('label', { class: 'row switch-row', 'data-id': id }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const btn = (label: string, ic: string, run: () => void, cls = ''): HTMLElement => h('button', { type: 'button', class: `btn tonal small ${cls}`.trim(), onclick: run }, icon(ic), label);
const hhmm = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const time = (label: string, id: string, at: number, set: (m: number) => void): HTMLElement => h('label', { class: 'nt-time' }, h('span', null, label), h('input', { type: 'time', dir: 'ltr', 'data-id': id, value: hhmm(at), onchange: (e: Event) => { const m = /^(\d\d):(\d\d)/.exec((e.target as HTMLInputElement).value); if (m) set(Number(m[1]) * 60 + Number(m[2])); } }));

// (Opened anew, the page lets go what the one before listened to.)
let last: (() => void) | null = null;
export async function notifyRows(): Promise<HTMLElement> {
  noticeStyle(); const box = h('div', { class: 'nt-rows' }), has = (x: string): boolean => getSettings().addons.includes(x), phone = out().name === 'android';
  // (New chapters have their switch in the manga section's own settings too: it is the same one.)
  const manga = has('manga') ? (await import('../manga/updates')).updatePrefs : null; let acc = await access(), look: { last?: number; manga?: boolean } | null = null;
  const kinds: [Kind, Key][] = [...(manga ? [['chapters', 'ntChapters'] as [Kind, Key]] : []), ...(has('anime') || has('tv') ? [['episodes', 'ntEpisodes'] as [Kind, Key]] : []), ...(has('video') ? [['videos', 'ntVideos'] as [Kind, Key]] : []), ['done', 'ntDone'], ['failed', 'ntFailed'], ...(manga ? [['site', 'ntSites'] as [Kind, Key]] : []), ['lists', 'ntLists'], ['app', 'ntApp']];
  const isOn = (k: Kind): boolean => (k === 'chapters' ? !!manga?.get().notify : !notePrefs().off.includes(k));
  const turn = (k: Kind, on: boolean): void => {
    if (k === 'chapters') manga?.edit((p) => ({ ...p, notify: on })); else { const off = notePrefs().off.filter((x) => x !== k); setNotePrefs({ off: on ? off : [...off, k] }); }
    // (The system is asked now, and only now. Refused: said once, and the row on top stays.)
    if (on && !acc.granted) void wantAccess().then(fresh); else if (on && acc.kinds.includes(k)) void openSystem(k);
  };
  const fresh = async (): Promise<void> => { acc = await access(); if (box.isConnected) draw(); };
  // (Drawn once: they follow what goes on by themselves.)
  const checks = checkRows(!phone), alerts = has('anime') || has('tv') ? (await import('./alertsManager')).alertsBell() : null; alerts?.classList.add('row-go');
  const list = h('button', { type: 'button', class: 'btn tonal small nt-list row-go', onclick: (e: Event) => void import('./noticesList').then((m) => m.noticesList(e)) }); const counts = (): void => { const n = freshCount(); list.replaceChildren(icon('bell'), h('span', null, t('open')), ...(n ? [h('span', { class: 'alerts-badge', 'aria-label': t('unNoticesN', { n }) }, n)] : [])); }; counts();
  const draw = (): void => {
    const p = notePrefs(), set = (patch: Parameters<typeof setNotePrefs>[0]): void => { setNotePrefs(patch); draw(); }; const focus = (document.activeElement as HTMLElement | null)?.closest('[data-id]')?.getAttribute('data-id');
    box.replaceChildren(...[
      acc.granted ? null : row(t('ntNoAccess'), btn(acc.settings ? t('ntToSettings') : t('notifyAllow'), 'bell', () => void wantAccess().then((ok) => (ok || !acc.settings ? undefined : openSystem())).then(fresh), 'nt-allow'), t('ntNoAccessHint'), 'nt-no'),
      row(t('unNotices'), list, t('unNoticesOld')), h('h4', { class: 'hook-head' }, t('ntKinds')), ...kinds.map(([k, name]) => sw(k, t(name), isOn(k), (on) => turn(k, on), acc.granted && acc.kinds.includes(k) && isOn(k) ? t('ntBlocked') : undefined)),
      h('h4', { class: 'hook-head' }, t('unWhen')), ...(manga || has('anime') || has('tv') ? [sw('digest', t('ntDigest'), p.digest.on, (on) => set({ digest: { ...p.digest, on } }), t('ntDigestHint')), p.digest.on ? h('div', { class: 'nt-times' }, time(t('ntTime'), 'digestAt', p.digest.at, (at) => set({ digest: { on: true, at } }))) : null] : []),
      sw('quiet', t('ntQuiet'), p.quiet.on, (on) => set({ quiet: { ...p.quiet, on } }), t('ntQuietHint')), p.quiet.on ? h('div', { class: 'nt-times' }, time(t('ntFrom'), 'quietFrom', p.quiet.from, (from) => set({ quiet: { ...p.quiet, from } })), time(t('ntTo'), 'quietTo', p.quiet.to, (to) => set({ quiet: { ...p.quiet, to } }))) : null,
      sw('hide', t('ntHide'), p.hide, (on) => set({ hide: on }), t('ntHideHint')), phone && !p.hide ? sw('lock', t('ntLock'), p.lock, (on) => set({ lock: on })) : null,
      h('h4', { class: 'hook-head' }, t('ckTitle')), checks, phone ? sw('closed', t('ntBackground'), p.closed, (on) => set({ closed: on }), [p.closed ? (look?.last ? t('ntBackLast', { when: near(look.last) }) : t('ntBackNever')) : '', p.closed && manga && look && !look.manga ? t('ntBackNoManga') : ''].filter(Boolean).join(' · ') || t('ntBackgroundHint')) : null,
      h('h4', { class: 'hook-head' }, t('more')), alerts ? row(t('unAlerts'), alerts, t('alertsHint')) : null,
      phone ? row(t('ntSystem'), btn(t('ntToSettings'), 'external', () => void openSystem(), 'nt-system')) : null,
      row(t('alertTest'), h('button', { type: 'button', class: 'btn tonal small notify-test', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; try { if (!(await sendTest()) && acc.granted) toast(t('alertDenied'), 'info', 5000); await fresh(); } finally { b.disabled = false; } } }, icon('bell'), t('sendNow')), t('alertTestHint')),
    ].filter((x): x is HTMLElement => !!x));
    if (focus) box.querySelector<HTMLElement>(`[data-id="${focus}"] input, input[data-id="${focus}"]`)?.focus();
  };
  const back = (): void => { if (!box.isConnected && seen) { off(); return; } seen ||= box.isConnected; if (!document.hidden) void fresh(); }; let seen = false; const offs = [onNotePrefs(() => { if (seen && !box.isConnected) off(); }), onTold(counts)], off = (): void => { document.removeEventListener('visibilitychange', back); for (const f of offs) f(); };
  last?.(); last = off; document.addEventListener('visibilitychange', back); draw(); setTimeout(() => { seen = box.isConnected; }, 1000);
  if (phone) void import('../notify/look').then(async (L) => { look = await L.lookState(); if (box.isConnected || !seen) draw(); }).catch(() => undefined);
  return box;
}
