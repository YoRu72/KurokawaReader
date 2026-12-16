// (A computer's mpv) where its sound goes: the chosen output device, or the system's when it is gone; and, on Windows,
// the output reloaded after a device change, sleep or a long time away (mpv's WASAPI output does not follow an HDMI or
// Bluetooth switch by itself) — the audio track put back after, and with loudness levelling on an exact seek in
// place, so dynaudnorm's look-ahead fills again and the sound does not run ahead of the picture.
import type { MpvControl } from './mpv';

export interface AudioDev { name: string; description: string }
/** mpv's audio-device-list (its JSON text) without «auto». */
export function audioDevicesOf(json: string | null | undefined): AudioDev[] {
  let list: unknown; try { list = JSON.parse(json || '[]'); } catch { return []; }
  if (!Array.isArray(list)) return [];
  return (list as Record<string, unknown>[]).map((d) => ({ name: typeof d.name === 'string' ? d.name : '', description: typeof d.description === 'string' ? d.description : '' })).filter((d) => d.name && d.name !== 'auto');
}
/** The device a choice plays on: «auto» for none, or for one no longer in the list. */
export function deviceFor(want: string, list: AudioDev[]): string {
  const w = want && want !== 'auto' ? want : 'auto';
  return w !== 'auto' && list.length && !list.some((d) => d.name === w) ? 'auto' : w;
}

async function applyDevice(m: MpvControl, want: string): Promise<string> {
  const target = want === 'auto' ? 'auto' : deviceFor(want, audioDevicesOf(await m.get('audio-device-list')));
  await m.put('audio-device', target).catch(async () => { if (target !== 'auto') await m.put('audio-device', 'auto').catch(() => undefined); });
  return target;
}

export function watchAudioOut(m: MpvControl, o: { device: string; windows: boolean; live: () => boolean }): { devicesChanged(json: string): void; stop(): void } {
  // (Every application asks for the choice itself, not the last device used: once it has fallen back to the system's,
  // the chosen one is taken again as soon as it is back in the list.)
  const want = o.device && o.device !== 'auto' ? o.device : 'auto';
  const selectedAudio = () => m.tracks().find((t) => t.type === 'audio' && t.selected)?.id ?? null;
  /** The audio track last playing, kept so a track mpv has dropped can be put back. */
  let lastAid = selectedAudio();
  if (want !== 'auto') void applyDevice(m, want).then(async (t) => {
    if (t === want) return;
    // (Opened on a device that is gone: mpv's output failed to start and dropped the audio track, and a new device
    // alone does not start it again — the output reloaded and the track put back.)
    const a = m.tracks().filter((x) => x.type === 'audio');
    const id = selectedAudio() ?? (a.find((x) => x.default) ?? a[0])?.id ?? null;
    lastAid = id ?? lastAid;
    await m.exec('ao-reload').catch(() => undefined);
    await m.put('aid', id ? String(id) : 'auto').catch(() => undefined);
  }).catch(() => undefined);
  let timer = 0; let lastList: string | null = null;
  const reload = () => {
    if (!o.windows || !o.live()) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = 0;
      void (async () => {
        // (mpv drops the audio track when the output fails to start: put back after the reload.)
        const aid = selectedAudio() ?? lastAid; lastAid = aid;
        await applyDevice(m, want).catch(() => undefined);
        await m.exec('ao-reload').catch(() => undefined);
        if (aid) await m.put('aid', String(aid)).catch(() => undefined);
        if (/dynaudnorm/.test((await m.get('af')) ?? '')) await m.exec('seek', '0', 'relative+exact').catch(() => undefined);
      })();
    }, 300);
  };
  // (Sleep can release the output without a device event: shown again → reloaded. A screensaver never hides the page:
  // the window back in focus after a minute or more away does it instead.)
  const onVis = () => { if (document.visibilityState === 'visible') reload(); };
  let blurAt = Date.now();
  const onBlur = () => { blurAt = Date.now(); };
  const onFocus = () => { if (Date.now() - blurAt >= 60_000) reload(); };
  document.addEventListener('visibilitychange', onVis); window.addEventListener('blur', onBlur); window.addEventListener('focus', onFocus);
  return {
    devicesChanged: (json) => { const was = lastList; lastList = json; if (was !== null && was !== json) reload(); },
    stop: () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('blur', onBlur); window.removeEventListener('focus', onFocus); window.clearTimeout(timer); timer = 0; },
  };
}
