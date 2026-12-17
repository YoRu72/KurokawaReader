// Release alerts sent on to the user's own Discord channel or Telegram chat, beside the notification on the device: a
// Discord webhook address, or a Telegram bot's token and a chat id, entered in Settings → Notifications (nothing is sent
// until one is). Each check's notices go out as one message per channel; a sent-state (channel, title, episode) is
// written BEFORE posting, and a post is skipped when it cannot be written, so a failing store never repeats a message.
// The address and token are kept on this device only (the key name keeps them out of backups — backup.ts SKIP).
import { t } from '../i18n';
import { request } from '../http';
import type { AlertNote } from './alerts';

export interface HookConfig { discord: string; tgToken: string; tgChat: string }
export type Channel = 'discord' | 'telegram';
const CONF = 'kt.webhooks.secret'; const SENT = 'kt.webhooks.sent';
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): boolean => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const hookConfig = (): HookConfig => ({ discord: '', tgToken: '', tgChat: '', ...read<Partial<HookConfig>>(CONF, {}) });
export function setHookConfig(o: Partial<HookConfig>): void { const c = { ...hookConfig(), ...o }; for (const k of Object.keys(c) as (keyof HookConfig)[]) c[k] = c[k].trim(); write(CONF, c); }

/* ---- what an entry must look like (a typo is told at once, not at the first release) */
export const DISCORD_RE = /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+\/?$/;
export const TG_TOKEN_RE = /^\d{5,}:[\w-]{20,}$/;
export const TG_CHAT_RE = /^(?:-?\d{3,}|@[A-Za-z0-9_]{4,})$/;
export const discordOk = (c: HookConfig = hookConfig()): boolean => DISCORD_RE.test(c.discord);
export const telegramOk = (c: HookConfig = hookConfig()): boolean => TG_TOKEN_RE.test(c.tgToken) && TG_CHAT_RE.test(c.tgChat);
/** Whether any channel is set (the check sends nothing otherwise). */
export const webhooksOn = (c: HookConfig = hookConfig()): boolean => discordOk(c) || telegramOk(c);

/* ---- the messages */
export interface HookItem { name: string; text: string; poster?: string }
const TEAL = 0x2a9d8f;   // (the app's accent; never a warm colour)
export function discordBody(head: string, items: HookItem[]): Record<string, unknown> {
  const embeds = items.slice(0, 10).map((i) => ({ title: i.name.slice(0, 250), description: i.text.slice(0, 240), color: TEAL, ...(i.poster && /^https:\/\//.test(i.poster) ? { thumbnail: { url: i.poster } } : {}) }));
  return { username: 'Kurokawa Tools', content: head, ...(embeds.length ? { embeds } : {}), allowed_mentions: { parse: [] } };
}
/** Plain text (no Markdown: a title's own * or _ would break it). */
export function telegramBody(head: string, items: HookItem[], chat: string): Record<string, unknown> {
  const lines = [head, ...(items.length ? [''] : []), ...items.slice(0, 8).map((i) => `• ${i.name} · ${i.text}`), ...(items.length > 8 ? [`+${items.length - 8}`] : [])];
  return { chat_id: chat, text: lines.join('\n'), disable_web_page_preview: true };
}
const urlOf = (ch: Channel, c: HookConfig): string => (ch === 'discord' ? c.discord : `https://api.telegram.org/bot${c.tgToken}/sendMessage`);
/** One message to one channel. Answers whether it went (2xx) and the status. */
export async function send(ch: Channel, head: string, items: HookItem[], c: HookConfig = hookConfig()): Promise<{ ok: boolean; status: number }> {
  if (ch === 'discord' ? !discordOk(c) : !telegramOk(c)) return { ok: false, status: 0 };
  const body = ch === 'discord' ? discordBody(head, items) : telegramBody(head, items, c.tgChat);
  try { const r = await request(urlOf(ch, c), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), timeoutMs: 15000, isolated: true }); return { ok: r.status >= 200 && r.status < 300, status: r.status }; }
  catch { return { ok: false, status: 0 }; }
}
/** Settings → «Send a test»: a sample message. */
export const sendTest = (ch: Channel): Promise<{ ok: boolean; status: number }> => send(ch, t('webhookTestBody'), [{ name: t('webhookTestTitle'), text: t('alertTestBody') }]);

/* ---- the sent-state */
type Sent = Record<string, number>;
const KEEP_MS = 60 * 86400_000; const MAX = 3000;
const sentKey = (ch: Channel, id: string, ep: string): string => `${ch}|${id}|${ep}`;
function pruned(s: Sent, now: number): Sent { const ks = Object.keys(s).filter((k) => now - s[k] <= KEEP_MS).sort((a, b) => s[b] - s[a]).slice(0, MAX); const o: Sent = {}; for (const k of ks) o[k] = s[k]; return o; }
/** A check's notices sent on: for each channel set, those with an episode not sent there before. Answers the posts made. */
export async function postNotes(notes: AlertNote[], c: HookConfig = hookConfig(), now = Date.now()): Promise<{ ch: Channel; ok: boolean; n: number }[]> {
  const out: { ch: Channel; ok: boolean; n: number }[] = [];
  for (const ch of ['discord', 'telegram'] as const) {
    if (ch === 'discord' ? !discordOk(c) : !telegramOk(c)) continue;
    const state = pruned(read<Sent>(SENT, {}), now);
    const fresh = notes.filter((n) => n.fresh.some((f) => !state[sentKey(ch, n.a.id, f.key)]));
    if (!fresh.length) continue;
    for (const n of fresh) for (const f of n.fresh) state[sentKey(ch, n.a.id, f.key)] = now;
    if (!write(SENT, state)) continue;   // (not written: not sent, or it would be sent again at every check)
    const r = await send(ch, t('webhookHead', { n: fresh.length }), fresh.map((n) => ({ name: n.a.name, text: n.text, poster: n.a.poster })), c);
    out.push({ ch, ok: r.ok, n: fresh.length });
  }
  return out;
}
