// The sheet of «Share over Wi-Fi»: the code, the address, what was taken and sent, the switch that lets the other
// device send files, Stop. Closing it leaves the share going (a message says so, with Stop); opening it again shows the
// running one, and offers to add what was chosen now, or to share only that.
import css from '../styles/wifisend.css' with { type: 'text' };
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, formatBytes, getLang, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { qrSvg } from '../ui/qr';
import { wifiPage } from './wifiPage';
import { wifiShareApi, type ShareItem, type WifiShare } from './wifishare';

/** The units sizes are written in (B, KB, …, or Arabic's), as formatBytes writes them now. */
const units = (): string[] => [0, 1, 2, 3, 4].map((i) => formatBytes(1024 ** i).replace(/[\u2066-\u2069]/g, '').replace(/^\S+\s+/, ''));
const page = (): string => wifiPage({ lang: getLang(), rtl: getLang() === 'ar', text: {
  title: t('wifiPageTitle'), files: t('wifiPageFiles'), all: t('wifiPageAll'), zip: t('wifiPageZip'), play: t('play'), open: t('open'), get: t('wifiPageGet'), send: t('wifiPageSend'), pick: t('wifiPagePick'), drop: t('wifiPageDrop'),
  sent: t('wifiPageSent'), failed: t('wifiPageFailed'), retry: t('tryAgain'), refused: t('wifiPageRefused'), full: t('wifiPageFull'), ended: t('wifiPageEnded') } });
/** A folder as the user knows it: without the phone's /storage/emulated/0/. */
const dirText = (d: string): string => d.replace(/^\/storage\/emulated\/\d+\//, '').replace(/^\\\\\?\\/, '');

/** The most files one share takes (KtShareServer.java, sharelogic.rs FILES_MAX): the rest is left out, which is said. */
const FILES_MAX = 5000;

let shown: (() => void) | null = null;

export async function wifiSheet(items: ShareItem[]): Promise<void> {
  const a = wifiShareApi(); if (!a) { toast(t('wifiShareUnavailable'), 'error'); return; }
  if (!document.getElementById('kt-wifisend-css')) document.head.append(h('style', { id: 'kt-wifisend-css' }, css));
  const was = await a.shareWifiStatus().catch(() => null);
  if (!items.length && !was?.running) { toast(t('wifiShareNothing'), 'error'); return; }
  shown?.(); document.querySelectorAll('.toast.with-action').forEach((x) => { if (x.firstElementChild?.textContent === t('wifiSendGoesOn')) x.remove(); });   // (said when it was closed: it is open again)
  let live = false, timer = 0, gone = false;
  const sh = openSheet(t('wifiShare'), t('close'), { onClose: () => {
    gone = true; clearInterval(timer); shown = null;
    if (live) toast(t('wifiSendGoesOn'), 'info', 5000, { label: t('wifiSendStop'), run: () => void a.shareWifiStop().then(() => toast(t('wifiSendEnded'))) });
  } });
  shown = () => { live = false; sh.close(); };
  const fail = (msg: string) => { live = false; clearInterval(timer); sh.body.replaceChildren(h('p', { class: 'hint' }, msg)); sh.actions.replaceChildren(); };
  const wait = () => { sh.body.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' }))); sh.actions.replaceChildren(); };

  const start = async (list = items, add = false) => {
    wait(); const paths = list.map((x) => x.path), names = list.map((x) => x.name); const dir = getSettings().downloadDir;
    try {
      const s = await a.shareWifi(add ? { paths, names, add: true } : { paths, names, page: page(), units: units(), into: dir && !dir.startsWith('content:') ? dir : '', note: { title: t('wifiShare'), sent: t('wifiSendNoteSent'), got: t('wifiSendNoteGot'), stop: t('wifiShareStop'), channel: t('wifiShare') } });
      if (gone) { if (!s.running) return; toast(t('wifiSendGoesOn'), 'info', 5000, { label: t('wifiSendStop'), run: () => void a.shareWifiStop() }); return; }
      if (!s.url) { await a.shareWifiStop().catch(() => undefined); fail(t('wifiShareNoNetwork')); return; }
      show(s);
    } catch (e) { const m = String((e as Error)?.message ?? e); if (gone) return; if (add && /ended/.test(m)) { await start(list); return; } /* (it stopped meanwhile: a new one of them) */ fail(/no files/.test(m) ? t('wifiSendCant') : m); }
  };
  const ended = (s: WifiShare | null) => { fail(s?.idle ? t('wifiSendEndedIdle') : t('wifiSendEnded')); if (items.length) sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => void start() }, icon('wifi'), t('wifiSendAgain'))); };

  const show = (first: WifiShare, fresh: ShareItem[] = []) => {
    live = true; const url = first.url ?? '';
    const qr = h('div', { class: 'qr-box' }); if (url) qr.innerHTML = qrSvg(url, 208);
    const files = h('p', { class: 'ws-line' }), most = h('p', { class: 'ws-line ws-dim', hidden: true }, t('wifiSendMost', { n: localDigits(FILES_MAX) })), stat = h('p', { class: 'ws-line ws-dim' });
    const sw = h('input', { type: 'checkbox', role: 'switch', checked: first.upload, onchange: () => { const on = sw.checked; void a.shareWifi({ upload: on }).then((s) => { sw.checked = s.upload; }, () => { sw.checked = !on; }); } }) as HTMLInputElement;
    const paint = (s: WifiShare) => {
      files.textContent = t('wifiSendFiles', { n: localDigits(s.files), size: formatBytes(s.bytes) }); most.hidden = s.files < FILES_MAX;
      stat.textContent = t('wifiSendStats', { n: localDigits(s.hits), sent: formatBytes(s.sent) }) + (s.got ? ` · ${t('wifiSendNoteGot', { n: localDigits(s.got) })}` : '');
    };
    paint(first);
    const other = fresh.length ? h('div', { class: 'ws-other' }, h('p', null, t('wifiSendOther', { n: localDigits(fresh.length) })), h('div', { class: 'ws-acts' },
      h('button', { type: 'button', class: 'btn primary', onclick: () => void start(fresh, true) }, icon('plus'), t('wifiSendAdd')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void start(fresh) }, t('wifiSendOnly')))) : null;
    sh.body.replaceChildren(...(other ? [other] : []), ...(url ? [
      h('p', { class: 'hint' }, t('wifiSendHint')), qr,
      h('button', { type: 'button', class: 'ws-url', title: t('copyLink'), 'aria-label': `${t('copyLink')}: ${url}`, onclick: () => void navigator.clipboard?.writeText(url).then(() => toast(t('copied')), () => undefined) }, h('code', { dir: 'ltr' }, url.replace(/[^/]*\/$/, ''), h('wbr'), /[^/]*\/$/.exec(url)?.[0] ?? ''), icon('copy')),
    ] : [h('p', { class: 'hint' }, t('wifiShareNoNetwork'))]), files, most, stat,
      h('label', { class: 'switch-row ws-up' }, h('span', null, t('wifiSendUpload'), h('small', { class: 'src' }, t('wifiSendUploadHint'), ' ', h('bdi', { dir: 'ltr' }, dirText(first.into)))), sw));
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { live = false; sh.close(); void a.shareWifiStop().then(() => toast(t('wifiSendEnded')), () => undefined); } }, icon('close'), t('wifiShareStop')));
    clearInterval(timer); timer = window.setInterval(async () => { const s = await a.shareWifiStatus().catch(() => null); if (!s || gone || !live) return; if (!s.running) { ended(s); return; } paint(s); }, 1500);
  };

  if (was?.running) { const has = new Set(was.chosen); show(was, items.filter((x) => !has.has(x.path))); } else await start();
}
