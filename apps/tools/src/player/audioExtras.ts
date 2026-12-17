// The audio menu's own tools beside the tracks and the delay (a phone's menu/audio.ts, a computer's pc/audioMenu.ts,
// mpv only): the channels live (audioChannels.ts), «Add an audio file» (extTracks.ts), «Set as default» for the
// delay, and the A/V sync assistant (syncAssist.ts) — press «Sound heard» when the sound comes and «Sound spotted» when
// its picture does; the delay counts between the presses and is applied at the second.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { AUDIO_CHANNELS, channelLabel, type AudioChannels } from './audioChannels';
import { SYNC_TICK, syncPress, syncValue, type SyncRun } from './syncAssist';

export interface AudioExtrasHost {
  delay(): number; setDelay(v: number): void;
  channels(): AudioChannels; setChannels(c: AudioChannels): void;
  /** Picks a file and adds it (true: added). */ addAudio(): Promise<boolean>;
  /** The delay now kept as the one every video starts with. */ setDefaultDelay(): void;
}
const fmtD = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${localDigits(Math.abs(v).toFixed(2))} s`;

/** The channels as a row of choices; the one on pressed. */
export function channelRow(host: AudioExtrasHost, pc = false): HTMLElement {
  const box = h('div', { class: pc ? 'pcx-chan' : 'chips kt-chan-chips', role: 'group', 'aria-label': t('audioChannels'), dir: 'auto' });
  const draw = () => box.replaceChildren(...AUDIO_CHANNELS.map((c) => h('button', { type: 'button', class: (pc ? 'pcx-chip' : 'chip') + (host.channels() === c ? ' on' : ''), 'data-chan': c, 'aria-pressed': String(host.channels() === c), onclick: () => { host.setChannels(c); draw(); } }, t(channelLabel(c)))));
  draw(); return box;
}
/** «Add an audio file» (a dub or a commentary track kept apart from the video). */
export function addAudioButton(host: AudioExtrasHost, pc = false, after?: () => void): HTMLElement {
  return h('button', { type: 'button', class: pc ? 'pcx-pop-foot-btn kt-audio-add' : 'btn tonal kt-audio-add', 'data-act': 'audio-add', onclick: async () => { if (await host.addAudio()) after?.(); } }, icon('upload'), h('span', null, t('audioAddFile')));
}
/** «Set as default»: this delay for every video from now on (Settings' own row). */
export function defaultDelayButton(host: AudioExtrasHost, pc = false): HTMLElement {
  return h('button', { type: 'button', class: pc ? 'pcx-delay-def' : 'btn text small kt-delay-default', 'data-act': 'delay-default', onclick: () => { host.setDefaultDelay(); toast(t('audioDelayDefaultSet', { d: fmtD(host.delay()) })); } }, icon('check'), h('span', null, t('setAsDefault')));
}
/** The sync assistant: two buttons and the delay counting while it runs; `paint` redraws the menu's own delay. */
export function syncAssistant(host: AudioExtrasHost, paint: () => void, pc = false): HTMLElement {
  let run: SyncRun | null = null; let timer = 0;
  const out = h('b', { class: 'kt-sync-val', dir: 'ltr', 'aria-live': 'polite' }, fmtD(host.delay()));
  const heard = h('button', { type: 'button', class: pc ? 'pcx-sync-btn' : 'btn tonal kt-sync-btn', 'data-act': 'sync-heard', onclick: () => press(1) }, t('syncHeard')) as HTMLButtonElement;
  const spotted = h('button', { type: 'button', class: pc ? 'pcx-sync-btn' : 'btn tonal kt-sync-btn', 'data-act': 'sync-spotted', onclick: () => press(-1) }, t('syncSpotted')) as HTMLButtonElement;
  const box = h('div', { class: pc ? 'pcx-sync' : 'kt-sync', 'data-running': 'false' },
    h('div', { class: 'kt-sync-head' }, h('span', { class: 'kt-sync-title', dir: 'auto' }, t('syncAssist')), out),
    h('small', { class: 'src kt-sync-hint', dir: 'auto' }, t('syncAssistHint')),
    // (Left to right in every language: «heard» is the earlier press in the usual order of the two.)
    h('div', { class: 'kt-sync-btns', dir: 'ltr' }, heard, spotted));
  const stop = () => { window.clearInterval(timer); timer = 0; };
  const show = () => { heard.disabled = run?.dir === 1; spotted.disabled = run?.dir === -1; box.dataset.running = String(!!run); };
  function press(dir: 1 | -1) {
    const r = syncPress(run, dir, performance.now(), host.delay()); run = r.run; show();
    if (r.apply !== null) { stop(); host.setDelay(r.apply); out.textContent = fmtD(host.delay()); paint(); return; }
    if (run && !timer) timer = window.setInterval(() => { if (!box.isConnected) { stop(); return; } if (run) out.textContent = fmtD(syncValue(run, performance.now())); }, SYNC_TICK);
  }
  return box;
}
