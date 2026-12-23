// Settings → Notifications: the list of release alerts (with its badge), and «Send to Discord or Telegram» — the user's
// own Discord webhook address, or a Telegram bot's token and chat id (tv/webhooks.ts); off until one is entered, each
// with «Send a test». Loaded with the card.
import { h, icon, toast } from '../ui/dom';
import { t } from '../i18n';
import { getSettings } from '../settings';

const row = (label: string, control: Node, hint?: string | Node) => h('div', { class: 'row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), control);

export async function notificationRows(): Promise<HTMLElement> {
  const W = await import('../tv/webhooks'); const M = await import('./alertsManager');
  const box = h('div', { class: 'hook-rows' });
  // (Built once and updated in place: a redraw would take the focus from the next field while typing.)
  const state = (): HTMLElement => h('span', { class: 'hook-state' });
  const setState = (el: HTMLElement, ok: boolean, filled: boolean): void => { el.className = 'hook-state' + (filled && !ok ? ' bad' : ok ? ' on' : ''); el.textContent = filled ? (ok ? t('webhookSet') : t('webhookInvalid')) : t('webhookOff'); };
  const test = (ch: 'discord' | 'telegram') => h('button', { type: 'button', class: 'btn tonal small hook-test', 'data-ch': ch, disabled: true, onclick: async (e: Event) => {
    const b = e.currentTarget as HTMLButtonElement; b.disabled = true;
    try { const r = await W.sendTest(ch); toast(r.ok ? t('webhookSent') : t('webhookFailed', { status: r.status ? `HTTP ${r.status}` : t('webhookNoAnswer') }), r.ok ? 'info' : 'error', 5000); } finally { update(); }
  } }, icon('share'), t('webhookTest')) as HTMLButtonElement;
  const c0 = W.hookConfig();
  const input = (key: 'discord' | 'tgToken' | 'tgChat', type: string, ph: string) => h('input', { type, dir: 'ltr', value: c0[key], placeholder: ph, autocomplete: 'off', spellcheck: false, 'data-hook': key,
    oninput: (e: Event) => { W.setHookConfig({ [key]: (e.target as HTMLInputElement).value }); update(); }, onchange: (e: Event) => { W.setHookConfig({ [key]: (e.target as HTMLInputElement).value }); update(); } });
  const dState = state(); const tState = state(); const dTest = test('discord'); const tTest = test('telegram');
  const update = (): void => {
    const c = W.hookConfig(); const dOk = W.discordOk(c); const tOk = W.telegramOk(c);
    setState(dState, dOk, !!c.discord); setState(tState, tOk, !!(c.tgToken || c.tgChat)); dTest.disabled = !dOk; tTest.disabled = !tOk;
  };
  const draw = (): void => {
    box.replaceChildren(
      row(t('alertsTitle'), (() => { const b = M.alertsBell(); b.classList.add('row-go'); return b; })(), t('alertsHint')),
      h('h4', { class: 'hook-head' }, t('webhookSection')), h('p', { class: 'hint' }, t('webhookHint')),
      row(t('webhookDiscord'), input('discord', 'url', 'https://discord.com/api/webhooks/…'), dState),
      h('div', { class: 'row-actions hook-actions' }, dTest),
      row(t('webhookTgToken'), input('tgToken', 'password', '123456:ABC…'), t('webhookTgTokenHint')),
      row(t('webhookTgChat'), input('tgChat', 'text', '-1001234567890'), tState),
      h('div', { class: 'row-actions hook-actions' }, tTest),
      ...(getSettings().addons.includes('manga') ? [h('label', { class: 'row switch-row' }, h('span', null, t('ckHookManga')), h('input', { type: 'checkbox', role: 'switch', 'data-hook': 'manga', checked: !!W.hookConfig().manga, onchange: (e: Event) => W.setHookConfig({ manga: (e.target as HTMLInputElement).checked }) }))] : []));
    update();
  };
  draw(); return box;
}
