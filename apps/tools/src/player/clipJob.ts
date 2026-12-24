// A clip cut in the background: ffmpeg runs on, the player closed or not, its progress in a small card that stays
// on whatever page you go to and, on a phone, in the notifications (a percentage); a pop-up when it is done, with
// the clip to open. Each way of encoding given (the phone's own encoder, then x264, then ffmpeg's MPEG-4) is
// tried in turn until one works; a failure says ffmpeg's own reason, not its last line.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits, formatBytes } from '../i18n';
import { ktPlugin } from '../native';
import { clipVerdict, probeFromFfmpegLog } from './clipArgs';

type Progress = { id: string; time: number; size?: number; speed?: number };
type Desk = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffmpegCancel(id: string): Promise<void>; onFfmpegProgress(cb: (p: Progress) => void): () => void; ffprobe?(path: string): Promise<unknown>; deletePath?(p: string): Promise<{ ok: boolean }> };
type Plug = { ffmpeg(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; ffmpegCancel(o: { id: string }): Promise<void>; addListener(ev: string, cb: (p: Progress) => void): Promise<{ remove(): void }>; progressNote?(o: { id: string; title: string; text: string; percent?: number; gone?: boolean; done?: boolean; failed?: boolean }): Promise<void>; ffprobe?(o: { path: string }): Promise<{ json: string }>; deletePath?(o: { path: string }): Promise<{ ok: boolean }>; mediaScan?(o: { path: string }): Promise<void>; openWith?(o: { path: string; mime: string; title: string }): Promise<void> };
const desk = (): Desk | null => { const d = window.kurokawaTools as unknown as Desk | undefined; return d?.ffmpeg ? d : null; };
const plug = (): Plug | null => { const p = ktPlugin() as unknown as Plug | null; return p?.ffmpeg ? p : null; };

export interface ClipRun { id: string; title: string; out: string; mime: string; total: number; attempts: string[][]; from?: number; srcName: string;
  /** Why the clip is not what was asked (converted to play everywhere, re-encoded, MKV): said on the card. */ why?: string;
  /** What the result must be (clipVerdict, by ffprobe): a broken or short file is removed and the reason said. */ verify?: { kind: 'video' | 'audio' | 'gif'; len: number };
  /** The source is a stream: a short result means its part has not come yet. */ stream?: boolean;
  /** A GIF for the computer's own encoder (kt:gif, vtgif.rs) instead of the attempts; they stay the fallback when the
   *  shell has no such call. */
  gif?: Record<string, unknown> }
type GifDesk = { gif?(o: Record<string, unknown>): Promise<{ code: number; log?: string; cancelled?: boolean }>; gifCancel?(id: string): Promise<void>;
  /** Tools 0.24: the High-quality GIF add-on (vtgifpack.rs), when it is the GIF engine. */ gifAddon?(o: Record<string, unknown>): Promise<{ code: number; log?: string; cancelled?: boolean }>; gifAddonCancel?(id: string): Promise<void> };

/** ffmpeg's reason in its log: the lines that say what went wrong, not the progress line nor «Conversion failed!». */
export function ffmpegReason(log: string): string {
  const lines = log.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).filter((x) => !/^(frame|size|time|bitrate|speed|progress|out_time|fps|stream_\d|dup_frames|drop_frames|total_size)=/i.test(x) && !/Conversion failed!?$/i.test(x));
  const bad = lines.filter((x) => /error|invalid|not supported|unsupported|unknown|failed|could not|cannot|can't|no such|does not|unable|incompatible/i.test(x));
  return (bad.length ? bad.slice(-2) : lines.slice(-2)).join(' — ').replace(/\[[a-z0-9_]+ @ 0x[0-9a-f]+\]\s*/gi, '').slice(0, 300);
}

let tray: HTMLElement | null = null;
const trayEl = () => { if (!tray || !tray.isConnected) { tray = h('div', { class: 'clip-tray', role: 'status' }); document.body.append(tray); } return tray; };
const fmt = (s: number) => { const m = Math.floor(s / 60), x = s - m * 60; return `${m}:${x.toFixed(1).padStart(4, '0')}`; };

export async function runClip(o: ClipRun): Promise<void> {
  const d = desk(); const p = plug(); if (!d && !p) return;
  const removeFile = async (path: string) => { try { if (p?.deletePath) await p.deletePath({ path }); else if (d?.deletePath) await d.deletePath(path); } catch { /* not there */ } };
  const bar = h('div', { class: 'task-bar thin' }, h('i', { style: { width: '2%' } })); const line = h('small', { dir: 'auto' }, t('cutPreparing'));
  let cancelled = false; let runId = o.id;
  const stopBtn = h('button', { type: 'button', class: 'icon-btn', title: t('cancel'), 'aria-label': t('cancel'), onclick: () => { cancelled = true; void (d ? d.ffmpegCancel(runId) : p!.ffmpegCancel({ id: runId })).catch(() => undefined); if (d) { void (d as unknown as GifDesk).gifCancel?.(runId).catch(() => undefined); void (d as unknown as GifDesk).gifAddonCancel?.(runId).catch(() => undefined); } } }, icon('close'));
  const card = h('div', { class: 'get-card clip-card' }, h('div', { class: 'get-head' }, h('span', { class: 'get-ic' }, icon('scissors')), h('div', { class: 'grow' }, h('b', { dir: 'auto' }, o.title), line), stopBtn), bar);
  trayEl().append(card);
  toast(t('clipBackground'));
  let lastNote = -1; let lastAt = 0;
  const note = (pct: number) => { const now = Date.now(); if (pct === lastNote || now - lastAt < 900) return; lastNote = pct; lastAt = now; void p?.progressNote?.({ id: o.id, title: t('clipCutting'), text: `${o.title} · ${localDigits(pct)}%`, percent: pct }).catch(() => undefined); };
  const onP = (pr: Progress) => { if (pr.id !== runId) return; const f = Math.max(0, Math.min(1, pr.time / Math.max(0.1, o.total))); const pct = Math.round(f * 100); (bar.firstChild as HTMLElement).style.width = `${Math.max(2, pct)}%`; line.textContent = `${localDigits(pct)}%${pr.speed ? ` · ${localDigits(pr.speed.toFixed(1))}×` : ''}${pr.size ? ` · ${formatBytes(pr.size)}` : ''}`; note(pct); };
  const off: (() => void) | { remove(): void } | null = d ? d.onFfmpegProgress(onP) : await p!.addListener('ffmpegProgress', onP);
  note(0);
  let reason = '';
  try {
    const g = d as unknown as GifDesk | null;
    // (The High-quality GIF add-on first when it is the engine — chosen, or Automatic and installed —; its reply
    // stands, a refusal said in words; without it the app's own encoder, then ffmpeg's attempts.)
    let byAddon = false;
    if (o.gif && g?.gifAddon) {
      const A = await import('../capture/gifAddon');
      if ((await A.engineNow()) === 'addon') {
        const r = await g.gifAddon({ ...o.gif, id: runId, kind: 'video' }).catch((e: unknown) => ({ code: -1, log: String((e as Error).message ?? e), cancelled: false }));
        if (r && typeof r.code === 'number') { byAddon = true; if (r.cancelled) cancelled = true; else if (r.code !== 0) reason = await A.addonReason(r.log || `gif ${r.code}`); }
      }
    }
    if (!byAddon && o.gif && g?.gif) {
      const r = await g.gif({ ...o.gif, id: runId }).catch((e: unknown) => ({ code: -1, log: String((e as Error).message ?? e), cancelled: false }));
      // (No reply of its kind — an older shell —: ffmpeg's attempts below instead.)
      if (!r || typeof r.code !== 'number') o.gif = undefined; else if (r.cancelled) cancelled = true; else if (r.code !== 0) reason = r.log || `gif ${r.code}`;
    }
    if (!byAddon && !(o.gif && g?.gif)) for (let i = 0; i < o.attempts.length && !cancelled; i++) {
      runId = i ? `${o.id}-${i}` : o.id; const att = o.attempts[i]; const outI = att[att.length - 1];
      const r = await (d ? d.ffmpeg({ id: runId, args: att }) : p!.ffmpeg({ id: runId, args: att })).catch((e: unknown) => ({ code: -1, log: String((e as Error).message ?? e) }));
      if (r.code === 0 && !cancelled) { reason = ''; o.out = outI; o.title = outI.split(/[\\/]/).pop() ?? o.title; break; }
      // (A failed or stopped attempt leaves nothing behind: the next one, or the user, starts clean.)
      await removeFile(outI);
      reason = ffmpegReason(r.log) || `ffmpeg ${r.code}`;
    }
    // The result probed before it is called done: nothing to play, or shorter or longer than the range → removed, said why.
    if (!cancelled && !reason && o.verify) {
      let pr: unknown = d?.ffprobe ? await d.ffprobe(o.out).catch(() => null) : p?.ffprobe ? await p.ffprobe({ path: o.out }).then((x) => JSON.parse(x.json) as unknown).catch(() => null) : null;
      // (No ffprobe beside the shell's ffmpeg — the computer's pack has none —: ffmpeg's own words on the file.)
      if (!(pr as { streams?: unknown[] } | null)?.streams?.length) { const r = await (d ? d.ffmpeg({ id: `${o.id}-check`, args: ['-hide_banner', '-nostdin', '-i', o.out] }) : p!.ffmpeg({ id: `${o.id}-check`, args: ['-hide_banner', '-nostdin', '-i', o.out] })).catch(() => ({ code: -1, log: '' })); pr = r?.log?.trim() ? probeFromFfmpegLog(r.log) : undefined; }
      // (Neither ffprobe nor ffmpeg said a word about the file — the check could not run —: the clip is kept, never removed unread.)
      const v = pr === undefined ? { ok: true as const } : clipVerdict(pr, o.verify); if (!v.ok) { await removeFile(o.out); reason = v.why !== 'long' && o.stream ? t('clipNotThere') : t('clipBadResult'); }
    }
  } finally { if (off) { if (typeof off === 'function') off(); else off.remove(); } }
  stopBtn.remove(); card.classList.add('done');
  // (The notice of how far it is goes; how it ended is told by the app's one door, notify/notify.ts.)
  const ended = () => { void p?.progressNote?.({ id: o.id, title: '', text: '', gone: true }).catch(() => undefined); };
  const leave = () => { card.classList.add('leaving'); setTimeout(() => card.remove(), 200); };
  if (cancelled) { await removeFile(o.out); line.textContent = t('cancelled'); ended(); setTimeout(leave, 2500); return; }
  if (reason) {
    line.textContent = reason; card.classList.add('failed'); card.append(h('div', { class: 'get-acts' }, h('button', { type: 'button', class: 'btn small text', onclick: leave }, t('close'))));
    ended(); void import('../notify/notify').then((m) => m.fileDone({ path: o.out, title: t('clipFailed'), text: `${o.title} · ${reason}`, ok: false })).catch(() => undefined);
    toast(`${t('clipFailed')}: ${reason}`, 'error', 8000); return;
  }
  // Done: said in a pop-up and the notifications, with the clip to open.
  void p?.mediaScan?.({ path: o.out }).catch(() => undefined);
  const open = () => { if (p?.openWith) void p.openWith({ path: o.out, mime: o.mime, title: o.srcName }).catch((er) => toast(String((er as Error).message ?? er), 'error')); else void import('../native').then((n) => n.openFolder(o.out)); };
  (bar.firstChild as HTMLElement).style.width = '100%';
  line.textContent = [o.from !== undefined ? t('clipDoneFrom', { at: fmt(o.from) }) : t('clipSaved'), o.why].filter(Boolean).join(' — ');
  card.append(h('div', { class: 'get-acts' }, h('button', { type: 'button', class: 'btn small text', onclick: leave }, t('close')), h('button', { type: 'button', class: 'btn small primary', onclick: () => { open(); leave(); } }, icon('external'), p?.openWith ? t('open') : t('showInFolder'))));
  setTimeout(leave, 15000);
  ended(); void import('../notify/notify').then((m) => m.fileDone({ path: o.out, title: t('clipSaved'), text: o.title, ok: true })).catch(() => undefined);
  toast(t('clipSavedName', { name: o.title }), 'info', 7000, { label: p?.openWith ? t('open') : t('showInFolder'), run: open });
}
