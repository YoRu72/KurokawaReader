// «Play on another device» (the player's More menu): the other phones and computers with the app on this network —
// a computer answers while its phone remote is on —, paired once with the code that device shows, then sent the
// video playing here, at the place it has reached; this one pauses. Only a web stream can be sent: a file on this
// device, or a stream the app serves to itself, the other device cannot open.
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { find, identity, pairBegin, pairCode, paired, pairedOf, send, type Paired, type Peer } from './lan';
import { localOnly } from './commands';

export interface Playing { url: string; name: string; localPath?: string; headers?: Record<string, string>; meta?: { title?: string; anilistId?: number; imdbId?: string; season?: number; episode?: number }; at(): number; pause(): void }

const PLAT: Record<string, string> = { windows: 'Windows', macos: 'macOS', linux: 'Linux', android: 'Android', ios: 'iOS' };
export const platLabel = (p: string): string => PLAT[p] ?? p;

export function playOnSheet(now: Playing): void {
  const sh = openSheet(t('playOn'), t('close')); const body = h('div', { class: 'lan-list' }); sh.body.append(body);
  if (localOnly(now.url, now.localPath)) { body.append(h('p', { class: 'hint' }, t('playOnLocal'))); return; }
  const go = async (p: Paired): Promise<void> => {
    const me = await identity();
    const r = await send(p, { action: 'open', url: now.url, name: now.name, at: Math.round(now.at() * 10) / 10, headers: now.headers ?? {}, ...(now.meta ? { meta: { title: now.meta.title, anilistId: now.meta.anilistId, imdbId: now.meta.imdbId, season: now.meta.season, episode: now.meta.episode } } : {}), from: me.name });
    if (r === 'ok') { now.pause(); toast(t('playOnSent', { name: p.name })); sh.close(); return; }
    if (r === 'unpaired') { toast(t('playOnUnpaired', { name: p.name }), 'error', 5000); void scan(); return; }
    toast(t('playOnFail', { name: p.name }), 'error', 5000);
  };
  const pair = async (p: Peer, row: HTMLElement): Promise<void> => {
    const b = await pairBegin(p);
    if (b !== 'ok') { toast(b === 'busy' ? t('pairBusy') : t('playOnFail', { name: p.name }), 'error', 5000); return; }
    const inp = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '7', dir: 'ltr', class: 'lan-code-in', 'aria-label': t('pairCodeAsk', { name: p.name }) }) as HTMLInputElement;
    const msg = h('small', { class: 'src' }, t('pairCodeAsk', { name: p.name }));
    const ok = h('button', { type: 'button', class: 'btn primary' }, icon('check'), t('pairGo')) as HTMLButtonElement;
    const submit = async () => {
      ok.disabled = true; const r = await pairCode(p, inp.value); ok.disabled = false;
      if (r === 'ok') { const q = pairedOf(p.id); if (q) await go(q); return; }
      msg.textContent = r === 'wrong' ? t('pairWrong') : r === 'unreachable' ? t('playOnFail', { name: p.name }) : t('pairExpired'); msg.classList.add('err');
      if (r !== 'wrong') { inp.disabled = true; ok.disabled = true; }
    };
    ok.addEventListener('click', () => void submit()); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') void submit(); });
    const box = h('div', { class: 'lan-pair' }, msg, h('div', { class: 'row' }, inp, ok)); row.after(box); inp.focus();
  };
  const rowOf = (p: Peer | Paired, seen: boolean): HTMLElement => {
    const pr = pairedOf(p.id);
    const r = h('button', { type: 'button', class: 'dest-row lan-row', 'data-peer': p.id }, icon(p.plat === 'android' || p.plat === 'ios' ? 'apps' : 'tv'),
      h('span', { class: 'grow' }, h('b', null, p.name), h('small', { class: 'src' }, [platLabel(p.plat), pr ? t('lanPairedTag') : t('lanNotPaired'), seen ? '' : t('lanNotSeen')].filter(Boolean).join(' · '))), icon(pr ? 'play' : 'key')) as HTMLButtonElement;
    r.addEventListener('click', () => { if (pr) void go(pr); else if ('host' in p && seen) void pair(p as Peer, r); });
    return r;
  };
  const again = h('button', { type: 'button', class: 'btn tonal' }, icon('refresh'), t('lanFindAgain')) as HTMLButtonElement;
  const scan = async (): Promise<void> => {
    again.disabled = true; body.replaceChildren(h('div', { class: 'row lan-wait' }, h('div', { class: 'spinner' }), h('span', { class: 'src' }, t('playOnFinding'))));
    const found = await find(1800); if (!sh.el.isConnected) return;
    const known = paired().filter((p) => !found.some((f) => f.id === p.id));
    body.replaceChildren(...found.map((p) => rowOf(p, true)), ...known.map((p) => rowOf(p, false)));
    if (!found.length) body.prepend(h('p', { class: 'hint' }, t('playOnNone')));
    again.disabled = false;
  };
  again.addEventListener('click', () => void scan()); sh.actions.append(again);
  void scan();
}
