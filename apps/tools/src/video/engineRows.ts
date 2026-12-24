// Settings → Video: yt-dlp's own rows — which version runs and since when, «Update», «Go back», and the releases it
// follows. The releases row only where the shell keeps versions side by side (the phone, the Tauri build): its answer
// names the channel.
import { h, icon, toast, pickButton } from '../ui/dom';
import { t, dateLocale } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { applyVideoQueue } from './queue';
import { videoStatus, rollbackVideo, type VideoStatus } from './ytdlp';

const day = (d?: string | null): string => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d ?? ''); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
/** A version among Arabic words keeps its own order. */
const ltr = (v: string): string => `\u2066${v}\u2069`;

/** A button as wide as its words: a version is not broken over two lines. */
const WHOLE = { flex: 'none', whiteSpace: 'nowrap' };

/** The rows, filled in once the shell has answered. */
export function engineRows(): HTMLElement[] {
  const line = h('small', { class: 'src', 'data-act': 'yt-version' }, '…');
  const upd = h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'yt-update', style: WHOLE }, icon('refresh'), t('videoUpdate')) as HTMLButtonElement;
  const back = h('button', { type: 'button', class: 'btn text small', 'data-act': 'yt-back', style: WHOLE, hidden: true }) as HTMLButtonElement;
  let st: VideoStatus | null = null;
  const read = async () => {
    st = await videoStatus();
    line.textContent = st?.version ? [ltr(st.version), st.nightly ? t('ytNightly') : '', day(st.date)].filter(Boolean).join(' · ') : t('ytNone');
    back.hidden = !st?.back; if (st?.back) back.replaceChildren(icon('history'), h('span', null, t('ytGoBack', { v: ltr(st.back) })));
    channel.hidden = !st?.channel;
  };
  const run = async (what: () => Promise<unknown>) => { upd.disabled = back.disabled = true; try { await what(); } catch { /* said */ } upd.disabled = back.disabled = false; await read(); };
  const update = async () => { await (await import('./updateAsk')).updateAndSay(); };
  upd.onclick = () => void run(update);
  back.onclick = () => void run(async () => { try { toast(t('videoRolledBack', { v: ltr((await rollbackVideo()) ?? '') })); } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); } });
  const pick = pickButton(t('ytChannel'), [['auto', t('ytAuto')], ['stable', t('ytStable')], ['nightly', t('ytNightly')]], getSettings().ytChannel ?? 'auto', (v) => { updateSettings({ ytChannel: v as 'auto' }); void applyVideoQueue().then(() => run(update)); }, t('close')); pick.style.flexShrink = '0';   // («Automatic (recommended)» whole on a computer too)
  const channel = h('div', { class: 'row', hidden: true }, h('span', null, t('ytChannel'), h('small', { class: 'src' }, t('ytChannelHint'))), pick);
  void read();
  return [h('div', { class: 'row yt-row' }, h('span', null, 'yt-dlp', line), h('div', { class: 'row-actions wrap', style: { gap: '8px', flexShrink: '0', maxWidth: '100%' } }, upd, back)), channel];
}
