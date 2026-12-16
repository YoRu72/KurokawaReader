// «Check the network» (Settings → Connection): can torrents find peers from here? Three answers side by side —
// HTTPS trackers (any of a few answering at all, through the app's own request path; none, but a well-known site
// does: the trackers may be down), UDP trackers and the DHT (the computer's shell: netcheck.rs — a UDP tracker's
// connect, the DHT routers' find_node and the nodes they hand back). A phone has no UDP of its own to ask with: those
// two say so. Nothing here touches a torrent. Ported from Harbor's src-tauri/src/torrent_engine/netcheck.rs (MIT).
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { request, type HttpResult } from '../http';

export const HTTPS_TRACKERS = ['https://tracker.zhuqiy.com:443/announce', 'https://tracker.nekomi.cn:443/announce', 'https://tracker.7471.top:443/announce', 'https://tr.zukizuki.org:443/announce', 'https://torrents.tmtime.dev:443/announce'];
export const WEB_PROBE = 'https://github.com/';

export type Mark = 'ok' | 'warn' | 'fail' | 'none';
export interface NetStep { id: 'https' | 'udp' | 'dht'; mark: Mark; detail: string }
type Ask = (url: string) => Promise<HttpResult>;
const ask: Ask = (url) => request(url, { timeoutMs: 6000, maxBytes: 1, isolated: true });
const hostOf = (u: string): string => { try { return new URL(u).hostname; } catch { return u; } };

/** HTTPS out: the first tracker that answers at all (any status — an announce without its fields is refused, which
 *  still proves the way there); none, but the web does: a warning; nothing: a failure. */
export async function httpsStep(a: Ask = ask, trackers = HTTPS_TRACKERS): Promise<NetStep> {
  // (All asked at once, the first to answer named: one after another, five silent trackers kept the sheet spinning 30 s.)
  const hit = await new Promise<string | null>((res) => { let left = trackers.length; if (!left) res(null); for (const u of trackers) void a(u).then((r) => (r && r.status > 0 ? res(u) : undefined), () => undefined).finally(() => { if (--left === 0) res(null); }); });
  if (hit) return { id: 'https', mark: 'ok', detail: t('netOkReached', { host: hostOf(hit) }) };
  const web = await a(WEB_PROBE).catch(() => null);
  return web && web.status > 0 ? { id: 'https', mark: 'warn', detail: t('netWarnHttps') } : { id: 'https', mark: 'fail', detail: t('netFailHttps') };
}
interface ShellAnswer { udp?: { ok?: boolean; host?: string }; dht?: { ok?: boolean; host?: string; nodes?: number } }
/** The shell's UDP and DHT answers as steps (no shell: «not checked on this device»). */
export function udpSteps(r: ShellAnswer | null): NetStep[] {
  if (!r) return [{ id: 'udp', mark: 'none', detail: t('netNotHere') }, { id: 'dht', mark: 'none', detail: t('netNotHere') }];
  return [
    r.udp?.ok ? { id: 'udp', mark: 'ok', detail: t('netOkReached', { host: (r.udp.host ?? '').split(':')[0] }) } : { id: 'udp', mark: 'warn', detail: t('netWarnUdp') },
    r.dht?.ok ? { id: 'dht', mark: 'ok', detail: t('netOkDht', { n: localDigits(r.dht.nodes ?? 0) }) } : { id: 'dht', mark: 'warn', detail: t('netWarnDht') },
  ];
}
async function shellCheck(): Promise<ShellAnswer | null> {
  const d = window.kurokawaTools as unknown as { netCheck?(): Promise<ShellAnswer> } | undefined;
  if (!d?.netCheck) return null;
  try { return await d.netCheck(); } catch { return { udp: { ok: false }, dht: { ok: false } }; }
}
/** Every step, the shell's and the page's side by side. */
export async function runNetCheck(): Promise<NetStep[]> {
  const [https, shell] = await Promise.all([httpsStep(), shellCheck()]);
  return [https, ...udpSteps(shell)];
}

const LABEL: Record<NetStep['id'], 'netStepHttps' | 'netStepUdp' | 'netStepDht'> = { https: 'netStepHttps', udp: 'netStepUdp', dht: 'netStepDht' };
const GLYPH: Record<Mark, string> = { ok: 'check', warn: 'info', fail: 'close', none: 'minus' };
const rowOf = (s: NetStep | null, id: NetStep['id']): HTMLElement => h('div', { class: `nc-row k-${s?.mark ?? 'busy'}`, 'data-step': id },
  h('span', { class: 'nc-mark', 'aria-hidden': 'true' }, s ? icon(GLYPH[s.mark]) : h('span', { class: 'spinner small' })),
  h('span', { class: 'grow' }, h('b', null, t(LABEL[id])), h('small', { class: 'src', dir: 'auto' }, s ? s.detail : t('netChecking'))));

/** The sheet: the three rows, filled when the checks come back; «Check again». */
export function netCheckSheet(): void {
  const sh = openSheet(t('netCheckTitle'), t('close'));
  const list = h('div', { class: 'nc-list', role: 'status', 'aria-live': 'polite' });
  const again = h('button', { type: 'button', class: 'btn tonal', onclick: () => void go() }, icon('refresh'), t('netCheckAgain')) as HTMLButtonElement;
  sh.body.append(h('p', { class: 'hint' }, t('netCheckHint')), list); sh.actions.append(again);
  const go = async () => {
    again.disabled = true; list.replaceChildren(rowOf(null, 'https'), rowOf(null, 'udp'), rowOf(null, 'dht'));
    const steps = await runNetCheck().catch(() => [] as NetStep[]);
    if (!list.isConnected) return;
    list.replaceChildren(...(['https', 'udp', 'dht'] as const).map((id) => rowOf(steps.find((s) => s.id === id) ?? { id, mark: 'fail', detail: t('netFailHttps') }, id)));
    again.disabled = false;
  };
  void go();
}
