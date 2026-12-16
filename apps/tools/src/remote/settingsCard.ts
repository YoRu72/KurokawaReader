// Settings → Controls & devices → Phone remote & devices: on a computer, the phone remote's switch, its code and
// address, whether a phone is connected and «New code»; on a computer and an Android phone, the devices this one has
// paired with (to send them a video) and «Forget». Loaded with the page's card.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { canFind, canRemote, forget, paired, type RemoteStatus } from './lan';
import { platLabel } from './playOn';

const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string, cls = ''): HTMLElement =>
  h('label', { class: `row switch-row ${cls}` }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));

export function lanBlock(): HTMLElement {
  const box = h('div', { class: 'lan-block' });
  const draw = (): void => {
    const kids: Node[] = [];
    if (canRemote()) {
      const on = !!getSettings().remote?.on;
      kids.push(sw(t('remoteOn'), on, (v) => void toggle(v), t('remoteHint'), 'remote-switch'));
      if (on) { const slot = h('div', { class: 'remote-slot center' }, h('div', { class: 'spinner' })); kids.push(slot); void show(slot); }
    }
    if (canFind()) {
      const list = paired();
      kids.push(h('div', { class: 'row' }, h('span', null, t('lanPaired'), h('small', { class: 'src' }, t('lanPairedHint')))));
      kids.push(list.length ? h('div', { class: 'dest-list lan-paired' }, ...list.map((p) => h('div', { class: 'dest-row', 'data-peer': p.id }, icon(p.plat === 'android' || p.plat === 'ios' ? 'apps' : 'tv'), h('span', { class: 'grow' }, h('b', null, p.name), h('small', { class: 'src' }, platLabel(p.plat))),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => { forget(p.id); draw(); } }, icon('trash'), t('lanForget')))))
        : h('p', { class: 'hint lan-none' }, t('lanNone')));
    }
    box.replaceChildren(...kids);
  };
  const toggle = async (v: boolean): Promise<void> => {
    const H = await import('./host');
    const st = v ? await H.startRemote().catch((e: unknown) => ({ on: false, url: null, error: String((e as Error)?.message ?? e) }) as RemoteStatus) : await H.stopRemote();
    if (v && !st?.on) { toast(t('remoteFailed', { error: st?.error ?? '' }), 'error', 6000); updateSettings({ remote: { on: false } }); draw(); return; }
    updateSettings({ remote: { on: v } }); draw();
  };
  const show = async (slot: HTMLElement): Promise<void> => {
    const H = await import('./host'); const st = await H.startRemote().catch(() => null);
    if (!st?.on) { slot.replaceChildren(h('p', { class: 'hint' }, t('remoteFailed', { error: st?.error ?? '' }))); return; }
    if (!st.url) { slot.replaceChildren(h('p', { class: 'hint' }, t('wifiShareNoNetwork'))); return; }
    const url = st.url; const { qrSvg } = await import('../ui/qr'); const qr = h('div', { class: 'qr-box' }); qr.innerHTML = qrSvg(url, 200);
    const phone = h('p', { class: 'src remote-phone' }, st.phone ? t('remotePhoneOn') : t('remotePhoneOff'));
    slot.classList.remove('center');
    slot.replaceChildren(h('p', { class: 'hint' }, t('remoteScanQr')), qr,
      h('div', { class: 'kt-url' }, icon('link'), h('code', { class: 'sel', dir: 'ltr' }, url), h('button', { type: 'button', class: 'kt-copy', 'aria-label': t('copyLink'), onclick: () => void navigator.clipboard?.writeText(url).then(() => toast(t('copied'))) }, icon('copy'))),
      phone, h('div', { class: 'row' }, h('span', null, t('remoteNewCode'), h('small', { class: 'src' }, t('remoteNewCodeHint'))), h('button', { type: 'button', class: 'btn tonal small remote-rekey', onclick: async () => { await H.newCode(); toast(t('remoteNewCodeDone')); draw(); } }, icon('refresh'), t('remoteNewCode'))));
    // (Whether a phone is on the page now: asked while the card is shown.)
    const tm = window.setInterval(async () => { if (!slot.isConnected) { clearInterval(tm); return; } const s = await (window.kurokawaTools as unknown as { remote?(o: object): Promise<RemoteStatus> } | undefined)?.remote?.({}).catch(() => null); if (s) phone.textContent = s.phone ? t('remotePhoneOn') : t('remotePhoneOff'); }, 2500);
  };
  draw();
  return box;
}
