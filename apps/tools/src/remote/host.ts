// The computer's side of the phone remote (Settings → Controls & devices → Phone remote): the shell serves the page
// (page.ts) and passes the phone's commands here; this hands the shell what plays about once a second, drives the open
// player (its root's handle, player.ts), moves the focus for the phone's pad, types into the box in focus, opens what a
// paired device sends, and shows the code while another device pairs. Loaded only when the remote is on.
import { h, openSheet, toast } from '../ui/dom';
import { t, getLang, localDigits } from '../i18n';
import { navigate } from '../router';
import { lanBridge, identity, type RemoteStatus } from './lan';
import { applyCommand, cleanOpen, nearest, snapshot, type Handle } from './commands';
import type { PageText } from './page';

type Kt = { setVolume(v: number): void; toggle(): void; seekTo(s: number): void; setSpeed(v: number): void; runAct(a: string): void; close(): void;
  readonly speed: number; readonly boost: number; readonly volMax: number; readonly subsOn: boolean; readonly hasList: boolean; readonly video: HTMLVideoElement; readonly title: string; readonly detail: string;
  audioTo?(i: number): boolean; subTo?(w: { lang?: string; titles?: string[] } | null): Promise<boolean> };

/** The open player as the remote drives it; null when none is open. (Also the Jellyfin cast target's: video/jellyfinRemote.ts.) */
export function playerHandle(): Handle | null { return handle(); }
function handle(): Handle | null {
  const root = document.querySelector<HTMLElement & { _kt?: Kt }>('.player-view.kt-player:not(.kt-start)'); const k = root?._kt; if (!k?.video) return null;
  const v = k.video;
  return { title: k.title, detail: k.detail, paused: v.paused, time: v.currentTime, duration: v.duration, volume: v.volume * (k.boost || 1), volMax: k.volMax, muted: v.muted, speed: k.speed, subsOn: k.subsOn, hasList: k.hasList,
    toggle: () => k.toggle(), play: () => { void v.play(); }, pause: () => v.pause(), seekTo: (s) => k.seekTo(s), setVolume: (x) => k.setVolume(x), setMuted: (m) => { v.muted = m; },
    setSpeed: (x) => k.setSpeed(x), key: (a) => k.runAct(a), close: () => k.close(), audioTo: k.audioTo, subTo: k.subTo };
}

const typing = (el: Element | null): el is HTMLInputElement | HTMLTextAreaElement => !!el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|file|color|hidden)$/i.test((el as HTMLInputElement).type)));
function textEntry(): { value: string; placeholder: string } | null { const a = document.activeElement; return typing(a) ? { value: a.value.slice(0, 500), placeholder: a.placeholder.slice(0, 120) } : null; }

/** The topmost layer's controls (a sheet over the page, else the page), the ones that can be seen. */
function controls(): HTMLElement[] {
  const layers = Array.from(document.querySelectorAll<HTMLElement>('.sheet-backdrop, .sheet, [role=dialog]')).filter((x) => x.offsetParent !== null || x.getClientRects().length);
  const top = layers.length ? layers[layers.length - 1] : document.body;
  return Array.from(top.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select, textarea, [tabindex]:not([tabindex="-1"])'))
    .filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(x).visibility !== 'hidden'; });
}

function nav(key: string): void {
  if (key === 'back') { void import('../ui/backnav').then((m) => { if (!m.goBack('back')) m.goBack('esc'); }); return; }
  const a = document.activeElement as HTMLElement | null;
  if (key === 'select') { if (a && a !== document.body) { if (typing(a)) a.focus(); else a.click(); } return; }
  if (key !== 'up' && key !== 'down' && key !== 'left' && key !== 'right') return;
  // (The player open: its own arrows — seek and volume, as the keyboard's.)
  if (handle()) { const map: Record<string, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }; document.dispatchEvent(new KeyboardEvent('keydown', { key: map[key], code: map[key], bubbles: true })); return; }
  const list = controls(); const at = a && list.includes(a) ? a : null;
  const box = (e: HTMLElement) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
  const i = nearest(at ? box(at) : null, list.map(box), key);
  if (i >= 0) { list[i].focus({ preventScroll: false }); list[i].scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

function setText(value: string, submit: boolean): void {
  const a = document.activeElement;
  if (!typing(a)) return;
  const set = Object.getOwnPropertyDescriptor(a.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')?.set;
  set?.call(a, value); a.dispatchEvent(new Event('input', { bubbles: true }));
  if (submit) { a.dispatchEvent(new Event('change', { bubbles: true })); a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); a.form?.requestSubmit?.(); }
}

function openSearch(): void { navigate('/search'); setTimeout(() => document.querySelector<HTMLInputElement>('.view input[type=search], input[type=search]')?.focus(), 350); }
const VIEWS: Record<string, string> = { anime: '/anime', tv: '/tv', videos: '/videos', downloads: '/', search: '/search' };

/** A video a paired device sent: the one playing stopped, this one opened at the place it was sent from. */
async function openSent(c: Record<string, unknown>): Promise<void> {
  const s = cleanOpen(c); if (!s) return;
  if (s.from) toast(t('playOnArrived', { name: s.from }), 'info', 4000);
  document.querySelectorAll('.player-view.kt-player:not(.kt-start)').forEach((el) => el.dispatchEvent(new CustomEvent('kt-close', { detail: 'replaced' })));
  const m = await import('../views/player');
  await m.openPlayer(s.url, s.name, { headers: Object.keys(s.headers).length ? s.headers : undefined, startAt: s.at || undefined, ...(s.meta ? { meta: s.meta } : {}) });
}

export function onCommand(c: Record<string, unknown>): void {
  if (!c || typeof c !== 'object') return;
  const r = applyCommand(handle(), c); if (r !== 'host') { push(true); return; }
  switch (c.action) {
    case 'nav': nav(String(c.key ?? '')); break;
    case 'setText': setText(String(c.value ?? '').slice(0, 500), false); break;
    case 'submitText': setText(String(c.value ?? textEntry()?.value ?? '').slice(0, 500), true); break;
    case 'openSearch': openSearch(); break;
    case 'openView': { const p = VIEWS[String(c.view)]; if (p) { if (p === '/search') openSearch(); else navigate(p); } break; }
    case 'open': void openSent(c); break;
  }
  setTimeout(() => push(true), 120);
}

let pairSheet: ReturnType<typeof openSheet> | null = null; let pairTimer = 0;
function onPair(e: { code?: string; peer?: string; secs?: number; done?: boolean; ok?: boolean }): void {
  if (e.done) { clearInterval(pairTimer); pairSheet?.close(); pairSheet = null; if (e.ok) toast(t('pairDone')); return; }
  if (!e.code) return;
  pairSheet?.close(); clearInterval(pairTimer);
  const sh = openSheet(t('pairTitle'), t('close')); pairSheet = sh; let left = Math.max(1, e.secs ?? 120);
  const secs = h('p', { class: 'src' }); const tick = () => { secs.textContent = t('pairLeft', { n: localDigits(left) }); if (--left < 0) { clearInterval(pairTimer); sh.close(); } };
  sh.body.append(h('p', { class: 'hint' }, t('pairCodeShown', { name: e.peer || t('lanAnother') })), h('div', { class: 'lan-code', dir: 'ltr' }, localDigits(e.code.replace(/(\d{3})(\d{3})/, '$1 $2'))), secs);
  tick(); pairTimer = window.setInterval(tick, 1000);
}

let offs: (() => void)[] = []; let timer = 0; let last = '';
function push(force = false): void {
  const b = lanBridge(); if (!b.remotePush) return;
  const s = snapshot(handle(), textEntry()); const key = JSON.stringify({ ...s, at: 0 });
  if (!force && key === last) return; last = key;
  void b.remotePush({ state: JSON.stringify(s) }).catch(() => undefined);
}

function pageText(): PageText {
  return { title: t('rmTitle'), idle: t('rmIdle'), offline: t('rmOffline'), badKey: t('rmBadKey'), play: t('play'), pause: t('pause'), back10: t('rmBack10'), fwd10: t('rmFwd10'), prev: t('rmPrev'), next: t('rmNext'),
    mute: t('rmMute'), volume: t('rmVolume'), subs: t('rmSubs'), speed: t('rmSpeed'), stop: t('rmStop'), browse: t('rmBrowse'), up: t('rmUp'), down: t('rmDown'), left: t('rmLeft'), right: t('rmRight'), ok: t('rmOk'), back: t('back'),
    search: t('rmSearch'), type: t('rmType'), typeHint: t('rmTypeHint'), enter: t('rmEnter'), noBox: t('rmNoBox'), anime: t('rmAnime'), tv: t('rmTv'), downloads: t('rmDownloads'), videos: t('rmVideos'), seek: t('rmSeek') };
}

/** The remote started (or given the page again in the language now in use) → the shell's status. */
export async function startRemote(): Promise<RemoteStatus | null> {
  const b = lanBridge(); if (!b.remote) return null;
  const { remotePage } = await import('./page'); const me = await identity(); const lang = getLang();
  const st = await b.remote({ on: true, page: remotePage({ lang, rtl: lang === 'ar', name: me.name, text: pageText(), digits: localDigits('1') === '١' ? 'arab' : 'latn' }) });
  if (!st?.on) return st;
  if (!offs.length) {
    if (b.onRemote) offs.push(b.onRemote(onCommand));
    if (b.onRemotePair) offs.push(b.onRemotePair(onPair));
    timer = window.setInterval(() => push(), 1000);
    // (A box taking or losing the focus told at once: the phone's typing row follows it.)
    const f = () => setTimeout(() => push(), 30); document.addEventListener('focusin', f); document.addEventListener('focusout', f); offs.push(() => { document.removeEventListener('focusin', f); document.removeEventListener('focusout', f); });
  }
  push(true);
  return st;
}

export async function stopRemote(): Promise<RemoteStatus | null> {
  for (const o of offs.splice(0)) { try { o(); } catch { /* gone */ } }
  clearInterval(timer); last = '';
  return (await lanBridge().remote?.({ on: false }).catch(() => null)) ?? null;
}

/** A new key: the phone's address and every pairing stop working. */
export async function newCode(): Promise<RemoteStatus | null> { return (await lanBridge().remote?.({ rekey: true }).catch(() => null)) ?? null; }

