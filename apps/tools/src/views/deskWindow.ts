// Settings → Window (the computer's shell only; loaded when the card is drawn): the window kept on top of others,
// videos paused when it is minimised or in the background (and played on when it is back), the cover as the window's
// icon while a video plays, the interface's graphics back end (Windows; from the next start), stremio: links opened by
// this app (the system's handler, asked for), the memory the app holds now, and Discord's «Watching» — off until the
// person enters an application ID of their own (the app carries none). The tray has the first three switches too.
import { h, icon, toast, pickButton } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { whileOn } from '../ui/liveEvents';

export interface DiscordPrefs { on?: boolean; appId?: string; hideTitle?: boolean; showPaused?: boolean; poster?: boolean; time?: boolean }
interface WinPrefs { onTop: boolean; pauseMin: boolean; pauseUnfocus: boolean; gfx: string; gfxNow?: string; gfxCan?: boolean }
interface Bridge {
  os?: string;
  winPrefs?(o: Partial<WinPrefs>): Promise<WinPrefs>; onWinPrefs?(cb: (p: WinPrefs) => void): () => void;
  scheme?(o: { scheme: string; on?: boolean }): Promise<{ can: boolean; on: boolean }>;
  procMemory?(): Promise<{ bytes: number; count: number }>;
  discord?(o: { appId?: string; presence?: unknown }): Promise<{ status: string }>;
}
const bridge = (): Bridge | undefined => window.kurokawaTools as unknown as Bridge | undefined;
let tray: WinPrefs | null = null;
const fromTray = (run: () => void): unknown => bridge()?.onWinPrefs?.((p) => { if (p && typeof p === 'object') { tray = p; run(); } });

/** Whether this card belongs here: the Tauri shell on a computer, which answers winPrefs. */
export const hasWindowCard = (): boolean => (window as unknown as { __KT_SHELL__?: string }).__KT_SHELL__ === 'tauri' && typeof bridge()?.winPrefs === 'function';

/** An application ID as Discord gives them: 15 to 22 digits. */
export const validAppId = (s: string): boolean => /^\d{15,22}$/.test(s.trim());

const GFX: [string, 'winGfxAuto' | 'winGfxD3d11' | 'winGfxGl' | 'winGfxVulkan' | 'winGfxSoftware'][] = [['auto', 'winGfxAuto'], ['d3d11', 'winGfxD3d11'], ['opengl', 'winGfxGl'], ['vulkan', 'winGfxVulkan'], ['software', 'winGfxSoftware']];

const swRow = (label: string, on: boolean, set: (v: boolean) => void | Promise<void>, key: string, hint?: string): HTMLElement => {
  const c = h('input', { type: 'checkbox', role: 'switch', 'data-win': key, checked: on, onchange: (e: Event) => void set((e.target as HTMLInputElement).checked) }) as HTMLInputElement;
  return h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), c);
};

/** Discord's status word as the person reads it. */
export function discordSaid(s: string): string {
  if (s === 'off') return t('discordStOff');
  if (s === 'shown') return t('discordStShown');
  if (s === 'connected') return t('discordStConnected');
  if (/not running/i.test(s)) return t('discordStNoApp');
  return t('discordStOther', { why: s });
}

/** The card's rows (straight in the card, after its title, as every card's rows are), filled once the shell has
 *  answered; a card no longer on the page stops listening to the tray. */
export function windowRows(box: HTMLElement): void {
  const d = bridge(); if (!d?.winPrefs) return;
  const head = box.querySelector(':scope > h3');
  let prefs: WinPrefs = { onTop: false, pauseMin: false, pauseUnfocus: false, gfx: 'auto' };
  const set = async (o: Partial<WinPrefs>) => { try { prefs = await d.winPrefs!(o); draw(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } };
  const draw = () => {
    const s = getSettings(); const dc: DiscordPrefs = s.discord ?? {};
    const setDc = (o: Partial<DiscordPrefs>): void => { updateSettings({ discord: { ...(getSettings().discord ?? {}), ...o } }); };
    const gfxRow = prefs.gfxCan ? h('div', { class: 'row', 'data-row': 'gfx' }, h('span', null, t('winGfx'), h('small', { class: 'src' }, t('winGfxHint') + (prefs.gfxNow && prefs.gfxNow !== prefs.gfx ? ` ${t('winGfxNext')}` : ''))),
      pickButton(t('winGfx'), GFX.map(([v, k]) => [v, t(k)] as [string, string]), prefs.gfx, (v) => void set({ gfx: v }), t('close'))) : null;
    // (A place kept for the stremio: switch, replaced by it once the shell says it can — no wrapper, so the rows keep their spacing.)
    const scheme = h('span', { class: 'win-scheme', hidden: true });
    if (d.scheme) void d.scheme({ scheme: 'stremio' }).then((r) => { if (r.can) scheme.replaceWith(swRow(t('winStremio'), r.on, async (v) => { try { const a = await d.scheme!({ scheme: 'stremio', on: v }); if (a.on !== v) toast(t('winStremioFailed'), 'error'); } catch { toast(t('winStremioFailed'), 'error'); } }, 'stremio', t('winStremioHint'))); }).catch(() => undefined);
    const memVal = h('small', { class: 'src win-mem-value' }, '…');
    const readMem = () => void d.procMemory?.().then((m) => { memVal.textContent = t('winMemoryValue', { size: formatBytes(m.bytes), n: localDigits(m.count) }); }).catch(() => { memVal.textContent = '—'; });
    const mem = d.procMemory ? h('div', { class: 'row', 'data-row': 'memory' }, h('span', null, t('winMemory'), memVal), h('button', { type: 'button', class: 'btn tonal small', onclick: readMem }, icon('refresh'), t('winMemoryRefresh'))) : null;
    if (mem) readMem();
    // (Discord: the ID first; the switch waits for a valid one.)
    const status = h('small', { class: 'src discord-status', dir: 'auto' });
    const tellStatus = () => void d.discord?.({}).then((r) => { status.textContent = t('discordStatus', { s: discordSaid(r.status) }); }).catch(() => undefined);
    const idOk = validAppId(dc.appId ?? '');
    const idInput = h('input', { type: 'text', dir: 'ltr', inputmode: 'numeric', autocomplete: 'off', spellcheck: 'false', class: 'discord-id', value: dc.appId ?? '', placeholder: '000000000000000000',
      onchange: (e: Event) => { const v = (e.target as HTMLInputElement).value.trim(); if (v && !validAppId(v)) { toast(t('discordAppIdBad'), 'error'); return; } setDc({ appId: v, ...(v ? {} : { on: false }) }); if (!v) void d.discord?.({ appId: '' }); draw(); } }) as HTMLInputElement;
    const discord = d.discord ? [
      h('label', { class: 'field win-discord-id' }, h('span', { class: 'label' }, t('discordAppId')), idInput, h('small', { class: 'src' }, t('discordAppIdHint'))),
      swRow(t('discordOn'), !!dc.on && idOk, (v) => { if (v && !idOk) { toast(t('discordAppIdBad'), 'error'); draw(); return; } setDc({ on: v }); if (!v) void d.discord?.({ appId: '' }); draw(); }, 'discord', t('discordHint')),
      ...(dc.on && idOk ? [swRow(t('discordHideTitle'), !!dc.hideTitle, (v) => setDc({ hideTitle: v }), 'discordHideTitle', t('discordHideTitleHint')), swRow(t('discordShowPaused'), dc.showPaused !== false, (v) => setDc({ showPaused: v }), 'discordShowPaused'),
        swRow(t('discordPoster'), dc.poster !== false, (v) => setDc({ poster: v }), 'discordPoster'), swRow(t('discordTime'), dc.time !== false, (v) => setDc({ time: v }), 'discordTime'), status] : [])] : [];
    if (dc.on && idOk) tellStatus();
    box.replaceChildren(...(head ? [head] : []),
      swRow(t('winOnTop'), prefs.onTop, (v) => set({ onTop: v }), 'onTop', t('winOnTopHint')),
      swRow(t('winPauseMin'), prefs.pauseMin, (v) => set({ pauseMin: v }), 'pauseMin', t('winPauseMinHint')),
      swRow(t('winPauseUnfocus'), prefs.pauseUnfocus, (v) => set({ pauseUnfocus: v }), 'pauseUnfocus', t('winPauseUnfocusHint')),
      swRow(t('winArt'), s.deskArt !== false, (v) => { updateSettings({ deskArt: v }); }, 'art', t('winArtHint')),
      ...([gfxRow, scheme, mem, ...discord] as (HTMLElement | null)[]).filter((x): x is HTMLElement => !!x));
  };
  void d.winPrefs({}).then((p) => { prefs = p; draw(); }).catch(() => undefined);
  // (The tray changed a switch: shown here at once.)
  whileOn(box, fromTray, () => { prefs = tray!; draw(); });
}
