// Release alerts sent on to the user's own Discord channel or Telegram chat, beside the notification on the device: a
// Discord webhook address, or a Telegram bot's token and a chat id, entered in Settings → Notifications (nothing is sent
// until one is). Each check's notices go out as one message per channel; a sent-state (channel, title, episode) is
// written BEFORE posting, and a post is skipped when it cannot be written, so a failing store never repeats a message.
// One that did not arrive (no network, the service away) waits, and is sent again with the clock (check/clock.ts) for
// three days. New chapters of manga go there only when that is switched on.
// The address and token are kept on this device only (the key name keeps them out of backups — backup.ts SKIP).
import { t } from '../i18n';
import { request } from '../http';
import type { Check } from '../check/clock';
import type { AlertNote } from './alerts';

export interface HookConfig { discord: string; tgToken: string; tgChat: string; /** New chapters of manga too. */ manga?: boolean }
export type Channel = 'discord' | 'telegram';
const CONF = 'kt.webhooks.secret'; const SENT = 'kt.webhooks.sent';
const read = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const write = (k: string, v: unknown): boolean => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const hookConfig = (): HookConfig => ({ discord: '', tgToken: '', tgChat: '', ...read<Partial<HookConfig>>(CONF, {}) });
export function setHookConfig(o: Partial<HookConfig>): void { const c = { ...hookConfig(), ...o }; for (const k of ['discord', 'tgToken', 'tgChat'] as const) c[k] = c[k].trim(); write(CONF, c); }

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
/** What is sent of one title: its name, the words, and what it is about (episodes, chapters), so that none goes twice. */
export interface HookNews { id: string; name: string; text: string; poster?: string; eps: string[] }
type Post = { ch: Channel; ok: boolean; n: number };
/** A check's notices sent on: for each channel set, those with an episode not sent there before. Answers the posts made. */
export const postNotes = (notes: AlertNote[], c: HookConfig = hookConfig(), now = Date.now()): Promise<Post[]> => postItems(notes.map((n) => ({ id: n.a.id, name: n.a.name, text: n.text, eps: n.fresh.map((f) => f.key), ...(n.a.poster ? { poster: n.a.poster } : {}) })), c, now);
export async function postItems(news: readonly HookNews[], c: HookConfig = hookConfig(), now = Date.now()): Promise<Post[]> {
  const out: Post[] = [];
  for (const ch of ['discord', 'telegram'] as const) {
    if (ch === 'discord' ? !discordOk(c) : !telegramOk(c)) continue;
    const state = pruned(read<Sent>(SENT, {}), now);
    const fresh = news.filter((n) => n.eps.some((e) => !state[sentKey(ch, n.id, e)]));
    if (!fresh.length) continue;
    for (const n of fresh) for (const e of n.eps) state[sentKey(ch, n.id, e)] = now;
    if (!write(SENT, state)) continue;   // (not written: not sent, or it would be sent again at every check)
    // (Ten titles are what one message holds.)
    for (let i = 0; i < fresh.length; i += 10) { const part = fresh.slice(i, i + 10), r = await send(ch, t('webhookHead', { n: part.length }), part, c); if (!r.ok) write(WAIT, [...waiting(), { ch, at: now, news: part }].slice(-20)); out.push({ ch, ok: r.ok, n: part.length }); }
  }
  if (waiting().length) void import('../check/clock').then((m) => m.poke()).catch(() => undefined); return out;
}

/* ---- what did not arrive */
const WAIT = 'kt.tmp.hooks'; const GIVE_UP = 3 * 86400_000;
interface Waiting { ch: Channel; at: number; news: HookNews[] }
export const waiting = (): Waiting[] => { const l = read<Waiting[]>(WAIT, []); return Array.isArray(l) ? l.filter((w) => w && Array.isArray(w.news)) : []; };
export async function postWaiting(c: HookConfig = hookConfig(), now = Date.now()): Promise<{ sent: number; left: number }> {
  const l = waiting(), left: Waiting[] = []; let sent = 0; for (const w of l) { if (now - w.at > GIVE_UP || (w.ch === 'discord' ? !discordOk(c) : !telegramOk(c))) continue; if ((await send(w.ch, t('webhookHead', { n: w.news.length }), w.news, c)).ok) sent++; else left.push(w); }
  // (What came meanwhile stays.)
  const had = new Set(l.map((w) => JSON.stringify(w))); write(WAIT, [...left, ...waiting().filter((w) => !had.has(JSON.stringify(w)))]); return { sent, left: left.length };
}
/** For the clock: only while something waits. */
export const hooksCheck: Check = { id: 'hooks', every: () => (waiting().length ? 3600_000 : 0), async run() { const r = await postWaiting(); return r.left ? { ended: 'failed', why: 'source' } : { ended: 'ok', found: r.sent }; } };
