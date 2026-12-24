// The cloud: what the debrid service is fetching for us (with its progress), what it already holds (every
// torrent on the account, each fetchable from here), and the account itself with its state (active, expiring,
// expired); with no key yet, where each service hands one out.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { t, formatBytes, localDigits, countFiles } from '../i18n';
import { debridServices, debridMessage, orThrow, accountHealth, DEBRID_NAMES, DEBRID_KEY_PAGES, type Debrid, type DebridTorrent, type DebridAccount, type DebridId } from '../debrid';
import { openExternal } from '../native';
import { pendingTransfers, latestOf, cancelTransfer, onTransfersChange, poll } from '../debrid/transfers';
import { getEngine } from '../engine';
import { getSettings } from '../settings';

export async function cloudSheet(): Promise<void> {
  // (Closed, it asks the services no more: a transfer that moved asked for the account and its list each time.)
  let closed = false, off: (() => void) | null = null; const sh = openSheet(t('cloud'), t('close'), { onClose: () => { closed = true; off?.(); } });
  const svcs = await debridServices(); if (closed) return;
  // (No key yet: where each service hands one out.)
  if (!svcs.length) { sh.body.append(h('p', { class: 'hint' }, t('debridNoService')), ...(Object.keys(DEBRID_KEY_PAGES) as DebridId[]).map((id) => h('button', { type: 'button', class: 'dest-row', onclick: () => void openExternal(DEBRID_KEY_PAGES[id]) }, icon('external'), h('span', { class: 'grow' }, t('debridGetKey', { service: DEBRID_NAMES[id] })), h('small', { class: 'src', dir: 'ltr' }, DEBRID_KEY_PAGES[id].replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''))))); return; }
  const box = h('div', { class: 'cloud-box' }); sh.body.append(box);
  const row = (name: string, line: string, pct: number | null, actions: HTMLElement[]) => h('div', { class: 'task-card cloud-row' }, h('span', { class: 'task-kind' }, icon('cloud')), h('span', { class: 'task-text' }, h('span', { class: 'task-name', dir: 'auto' }, name), h('span', { class: 'task-line' }, line), pct === null ? null : h('span', { class: 'task-bar' }, h('i', { style: { width: `${pct}%` } }))), h('span', { class: 'task-actions' }, ...actions));
  const draw = async () => {
    box.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' })));
    const parts: HTMLElement[] = [];
    for (const s of svcs) {
      const a = await s.account();
      parts.push(h('h4', null, a.ok ? `${s.name} · ${a.data.user}${a.data.expires ? ` · ${t('debridUntil', { d: new Date(a.data.expires).toLocaleDateString() })}` : ''}` : debridMessage(s.name, a), a.ok ? health(a.data) : null));
      const mine = pendingTransfers().filter((x) => x.service === s.id);
      for (const tr of mine) { const info = latestOf(tr.id); parts.push(row(info?.name || tr.name, info ? `${stateOf(info)}${info.speed ? ` · ${t('perSecond', { n: formatBytes(info.speed) })}` : ''}${info.seeders !== undefined ? ` · ↑${localDigits(info.seeders)}` : ''}` : t('debridWaiting'), info?.progress ?? 0, [iconButton('close', t('cancel'), () => void cancelTransfer(tr, true).then(draw))])); }
      const l = await s.torrents(); const all = l.ok ? l.data : [];
      const rest = all.filter((x) => !mine.some((m) => m.id === x.id));
      if (rest.length) parts.push(h('p', { class: 'src' }, t('debridOnAccount', { n: rest.length })));
      for (const x of rest.slice(0, 40)) parts.push(row(x.name, `${stateOf(x)} · ${x.size ? formatBytes(x.size) : ''}${x.files.length ? ` · ${countFiles(x.files.length)}` : ''}`, x.status === 'ready' ? null : x.progress, [
        ...(x.status === 'ready' ? [iconButton('download', t('download'), () => void fetchFrom(s, x))] : []), iconButton('trash', t('remove'), async () => { if (!confirm(t('debridDeleteConfirm', { name: x.name }))) return; const r = await s.remove(x.id); if (!r.ok) toast(debridMessage(s.name, r), 'error'); void draw(); })]));
    }
    box.replaceChildren(...parts);
  };
  off = onTransfersChange(() => void draw());
  void draw(); void poll();
}
/** The account's state as a tag (Harbor's debrid tab): active, expiring in N days, expired (or not premium). */
function health(a: DebridAccount): HTMLElement {
  const x = accountHealth(a); const text = x.status === 'active' ? t('debridActive') : x.status === 'expiring' ? t('debridExpiring', { n: localDigits(x.daysLeft ?? 0) }) : a.premium ? t('debridExpired') : t('debridNotPremium');
  return h('span', { class: `rel-tag debrid-health h-${x.status}`, role: 'status' }, text);
}
const stateOf = (x: DebridTorrent): string => t(x.status === 'ready' ? 'debridStateReady' : x.status === 'downloading' ? 'debridStateFetching' : x.status === 'queued' ? 'debridStateQueued' : x.status === 'error' ? 'stateFailed' : 'stateQueued') + (x.status === 'downloading' ? ` ${localDigits(x.progress)}%` : '');
async function fetchFrom(s: Debrid, x: DebridTorrent): Promise<void> {
  try {
    const full = x.files.length ? x : orThrow(s, await s.torrent(x.id)); const eng = getEngine(); const base = getSettings().downloadDir;
    const dir = full.files.length > 1 && base && !base.startsWith('content:') ? `${base.replace(/[\\/]$/, '')}/${full.name.replace(/[\\/:*?"<>|]+/g, ' ').trim()}` : base || undefined;
    let n = 0; for (const f of full.files) { const r = await s.fileLink(full, f); if (!r.ok && r.code === 'no-link') continue; const l = orThrow(s, r); await eng.add({ source: { url: l.url }, name: f.name.split('/').pop() || l.name, dir, meta: { debrid: s.id, hash: full.hash } }); n++; }
    toast(t('debridReady', { name: full.name, n: countFiles(n) }));
  } catch (e) { toast(String((e as Error).message ?? e), 'error', 5000); }
}
