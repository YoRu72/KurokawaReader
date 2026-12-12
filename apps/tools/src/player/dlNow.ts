// «Download this video» (D14, after Harbor's use-video-download.ts): the online video being watched — a stream's link,
// not a download of the app's — kept on the disk. Its state from the engine's list: idle, preparing, downloading
// (percent, speed; a tap cancels), done (Show in folder), failed (try again). A file goes to the downloader itself;
// HLS to yt-dlp, which joins its parts (as views/animeStream.ts does). Loaded on the first tap of its tool.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import type { PlayerSource } from './source';
import { openMenu } from './menu/host';

export type Origin = { url: string; headers: Record<string, string>; hls?: boolean };
export type DlNow = { kind: 'idle' } | { kind: 'preparing' } | { kind: 'downloading'; pct: number; speed: number; task: Task } | { kind: 'done'; task: Task } | { kind: 'error'; message: string; task?: Task };

/** The stream's own address (what the player was opened with), when it is an online video and not a download's. */
export const originOf = (src: PlayerSource): Origin | null => { const o = (src as PlayerSource & { origin?: Origin }).origin; return o?.url && !src.task && !src.localPath ? o : null; };
/** The state of this video's download, from the engine's list (the newest task with its address). */
export function stateOf(o: Origin, tasks: readonly Task[], preparing = false): DlNow {
  const x = [...tasks].reverse().find((y) => y.source.url === o.url);
  if (!x) return preparing ? { kind: 'preparing' } : { kind: 'idle' };
  if (x.state === 'done' || x.state === 'seeding') return { kind: 'done', task: x };
  if (x.state === 'failed') return { kind: 'error', message: x.error ?? t('stateFailed'), task: x };
  return { kind: 'downloading', pct: x.total > 0 ? Math.min(100, Math.floor((x.done / x.total) * 100)) : 0, speed: x.downSpeed || 0, task: x };
}
/** A name for the file: the title shown, made safe; HLS gets its extension from yt-dlp. */
const fileName = (name: string, o: Origin): string => { const base = name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150) || 'video'; return o.hls ? base : /\.(mp4|mkv|webm|m4v|mov)$/i.test(base) ? base : `${base}${/\.(mkv|webm|m4v|mov)(\?|$)/i.exec(o.url)?.[0].replace(/\?$/, '') ?? '.mp4'}`; };

/** Adds the download: a file to the engine, HLS to yt-dlp (refused when this device has no yt-dlp). */
export async function startDl(src: PlayerSource, o: Origin): Promise<Task> {
  const meta = src.meta; const name = fileName(src.name, o);
  const dir = meta?.anilistId || meta?.imdbId ? await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta)).catch(() => undefined) : undefined;
  const source = { url: o.url, ...(Object.keys(o.headers).length ? { headers: o.headers } : {}) };
  if (!o.hls) return getEngine().add({ source, name, sequential: true, ...(meta ? { meta } : {}), ...(dir ? { dir } : {}) });
  const { videoSupported } = await import('../video/ytdlp'); if (!videoSupported()) throw new Error(t('streamNeedsVideo'));
  return getEngine().add({ source, name, ...(meta ? { meta } : {}), ...(dir ? { dir } : {}), video: { title: name, headers: o.headers, outName: name } });
}

/** The tool's menu: the state as it moves, and the one thing to do from it. */
export function dlNowMenu(src: PlayerSource): void {
  const o = originOf(src); if (!o) return;
  const eng = getEngine(); let preparing = false; let last: Task[] = [];
  const m = openMenu(t('plDownload'), { id: 'dlnow', onClose: () => off() }); m.el.classList.add('kt-dlnow');
  const line = h('p', { class: 'src kt-dlnow-line', role: 'status' }); const bar = h('div', { class: 'task-bar kt-dlnow-bar' }, h('i'));
  const act = h('div', { class: 'row-actions kt-dlnow-acts' });
  m.body.append(h('p', { class: 'kt-dlnow-name', dir: 'auto' }, src.name), bar, line, act);
  const draw = () => {
    const s = stateOf(o, last, preparing); m.el.dataset.state = s.kind;
    bar.hidden = s.kind !== 'downloading'; if (s.kind === 'downloading') (bar.firstChild as HTMLElement).style.inlineSize = `${s.pct}%`;
    line.textContent = s.kind === 'idle' ? t('plDownloadHint') : s.kind === 'preparing' ? t('plDownloadPrep') : s.kind === 'downloading' ? [t('plDownloadPct', { p: localDigits(s.pct) }), s.speed ? `\u2066${t('perSecond', { n: formatBytes(s.speed) })}\u2069` : ''].filter(Boolean).join(' · ') : s.kind === 'done' ? t('downloaded') : s.message;
    const b = (ic: string, label: string, fn: () => void, cls = 'btn primary') => h('button', { type: 'button', class: cls, 'data-act': ic, onclick: fn }, icon(ic), label);
    act.replaceChildren(...(s.kind === 'idle' ? [b('download', t('plDownload'), start)]
      : s.kind === 'preparing' ? [h('span', { class: 'spinner small' })]
        : s.kind === 'downloading' ? [b('close', t('cancel'), () => void eng.remove(s.task.id, true).catch((e) => toast(String((e as Error).message ?? e), 'error')), 'btn tonal danger')]
          : s.kind === 'done' ? [b('folder', t('showInFolder'), () => void import('../views/folder').then((f) => f.showInFolder(s.task)))]
            : [b('refresh', t('retry'), () => { if (s.task) void eng.remove(s.task.id, true).catch(() => undefined).then(start); else start(); }, 'btn tonal')]));
  };
  const start = () => { preparing = true; draw(); void startDl(src, o).then(() => { preparing = false; void eng.list().then((ts) => { last = ts; draw(); }); }, (e) => { preparing = false; draw(); toast(String((e as Error).message ?? e), 'error', 6000); }); };
  const off = eng.onChange((ts) => { last = ts; if (m.el.isConnected) draw(); });
  void eng.list().then((ts) => { last = ts; draw(); }).catch(() => undefined); draw();
}
