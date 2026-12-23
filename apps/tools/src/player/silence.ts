// «Skip silences» while a video plays (loaded only once the switch is on; the rules and their origin: silenceRules.ts).
// - A file of this device, with ffmpeg here: read in pieces from where the video is (120 s each, at most 6 minutes
//   ahead, a seek starts there), the map kept. Quiet parts are played faster or cut out, as chosen.
// - A stream, or a phone without the ffmpeg pack: mpv measures the level itself (a filter of the sound's one graph,
//   audioPreset.ts LEVEL) and is asked about five times a second; faster only — where a silence ends is not known
//   before it does. No level within 3 s of playing: said once, and left alone for this video.
// The picture is never cut unless chosen; a speed held or chosen by the viewer always wins; pausing, seeking, the end and
// leaving put the speed back; their own speed stays what is shown, kept and told (shownRate.ts).
import { AHEAD_S, Boost, Ear, join, knownTo, levelOf, loadMap, mapKey, nextPiece, parseSilences, partAt, saveMap, silenceSet, FOUND_S, type Quiet, type QuietMap, type SilenceSet } from './silenceRules';
import { LEVEL_PROP } from './audioPreset';
import { setBoosted } from './shownRate';
import { getPrefs } from './prefs';

/** How ffmpeg is run and a run of it ended (subsyncRun.ts audioRoute). */
export interface PieceReader { run(o: { id: string; args: string[] }): Promise<{ code: number; log: string }>; cancel?(id: string): Promise<unknown> }
export interface SilenceHost {
  root: HTMLElement; video: HTMLVideoElement;
  /** mpv plays: its properties read (null: the page's own player). */ get: ((name: string) => Promise<string | null>) | null;
  /** The file on this device. */ path?: string;
  /** The speed the viewer chose. */ speed: () => number;
  /** A speed held or locked by a finger or a key. */ held: () => boolean;
  scrubbing: () => boolean;
  /** The sound track playing, by its place among the file's. */ track: () => number;
  /** The level filter put in the sound's graph, or taken out. */ level: (on: boolean) => void;
  /** A jump of the player's own, not the viewer's (skipHost.ts jump). */ jump: (to: number) => void;
  /** The silences found, for the seek bar. */ marks: (q: Quiet[]) => void;
  /** «Not available for this video». */ none: () => void;
  /** Seconds saved in this video before now. */ before?: number;
  /** ffmpeg for this file (null: not here). */ reader?: () => Promise<PieceReader | null>;
  clock?: { now(): number; set(fn: () => void, ms: number): number; clear(id: number): void };
}
export interface SilencePlay { /** The choices changed. */ refresh(): void; /** Seconds saved in this video. */ saved(): number; stop(): void }

/** Asked about five times a second, twice that while a silence is played faster (the voice's return is then seen sooner). */
const ASK_MS = 200; const ASK_FAST_MS = 100;
/** Paused this long: no new piece is read until it plays again. */
const PAUSED_MS = 30_000;

const defaultReader = async (): Promise<PieceReader | null> => {
  const r = (await import('./subsyncRun')).audioRoute(); if (!r) return null;
  if (r.phone && !(await (await import('../packs')).statusKept().catch(() => null))?.ffmpeg?.version) return null;
  return r;
};

export function playSilences(o: SilenceHost): SilencePlay {
  const v = o.video; const clock = o.clock ?? { now: () => performance.now(), set: (f, ms) => window.setTimeout(f, ms), clear: (id) => window.clearTimeout(id) };
  const boost = new Boost(clock.now); const ear = new Ear();
  let s: SilenceSet = silenceSet(getPrefs()); let how: 'off' | 'wait' | 'map' | 'level' | 'none' = 'off'; let stopped = false; let turn = 0;
  let stalled = false; let last = { t: v.currentTime, at: clock.now() }; let timer = 0; let own = false; let writing = false; let cutDone = NaN; let pausedAt = v.paused ? clock.now() : 0;
  let reader: PieceReader | null = null; let map: QuietMap = { known: [], quiet: [] }; let key = ''; let reading: { id: string; from: number; to: number; off?: boolean } | null = null; let n = 0; let marked = '';
  let asking = false; let askedAt = 0; let told = false;

  /** The place now: mpv tells its own a few times a second, so it is run on from there at the speed it plays. */
  const place = (): number => (o.get && !v.paused && !v.seeking && !stalled ? last.t + Math.min(1.5, Math.max(0, clock.now() - last.at) / 1000) * (v.playbackRate || 1) : v.currentTime);
  const runs = (): boolean => !v.paused && !v.ended && !v.seeking && !stalled && v.readyState >= 1 && !o.scrubbing();
  const setRate = (r: number, up: boolean): void => { last = { t: place(), at: clock.now() }; setBoosted(v, up ? o.speed() : null); writing = true; v.playbackRate = r; writing = false; };

  function step(): void {
    clock.clear(timer); timer = 0; if (stopped) return;
    const cutting = how === 'map' && s.way === 'cut'; const at = place(); const was = boost.on;
    const part = how === 'level' ? ear.part(s.len) : how === 'map' ? partAt(map.quiet, at, s) : null;
    const now = { at, playing: runs(), held: o.held(), base: o.speed(), rate: v.playbackRate };
    const r = boost.step(now, cutting ? null : part, s.speed);
    if (r.rate !== undefined) setRate(r.rate, boost.on); else if (was && !boost.on) setBoosted(v, null);
    let wait = r.wait;
    if (cutting && part && now.playing && !now.held) {
      if (at < part.start) wait = ((part.start - at) / (now.rate || 1)) * 1000;
      // (Once each — a silence that grew by the next piece has another end —, unless the viewer goes back into it.)
      else if (part.end !== cutDone) { cutDone = part.end; boost.cut(part.end - at, now.base); own = true; last = { t: part.end, at: clock.now() }; o.jump(part.end); }
    }
    // (Counted from the last question: the place told as often as this would put it off for ever.)
    if (how === 'level' && now.playing) { const each = boost.on ? ASK_FAST_MS : ASK_MS; wait = Math.min(wait ?? Infinity, asking ? each : askedAt + each - clock.now()); }
    if (wait !== undefined) timer = clock.set(tick, Math.max(20, Math.min(boost.on ? 250 : 1000, wait)));
  }
  function tick(): void { if (how === 'level') void ask(); step(); }
  /** mpv's level now; the place it is heard at is the one of the question. */
  async function ask(): Promise<void> {
    if (asking || !o.get || !runs()) return;
    asking = true; const my = turn; const at = place(); const ran = Math.min(ASK_MS * 2, clock.now() - askedAt); askedAt = clock.now();
    const level = levelOf(await o.get(LEVEL_PROP).catch(() => null)); asking = false;
    if (stopped || my !== turn || how !== 'level' || !runs()) return;
    ear.hear(level, at, s.db, ran);
    if (ear.deaf) { o.level(false); none(); return; }
    step();
  }
  const say = (to: typeof how): void => { how = to; o.root.dataset.silenceBy = to; };
  function none(): void { say('none'); step(); if (!told) { told = true; o.none(); } }

  /* the file's pieces */
  const mark = (): void => { const l = map.quiet.filter((q) => q.end - q.start >= s.len - 1e-6); const k = `${key}|${s.len}|${l.length}|${l[l.length - 1]?.end ?? 0}`; if (k === marked) return; marked = k; o.root.dataset.silences = String(l.length); o.marks(l); };
  /** The map of the file's track and loudness of now (another one chosen: that one's). */
  function openMap(): void { if (!(v.duration > 0) || !Number.isFinite(v.duration)) return; const k = mapKey(o.path!, s.db, o.track()); if (k === key) return; if (reading) drop(); key = k; map = loadMap(k, v.duration); mark(); }
  function drop(): void { const r = reading; reading = null; if (r) { r.off = true; void reader?.cancel?.(r.id)?.catch(() => undefined); } }
  async function feed(): Promise<void> {
    if (stopped || how !== 'map' || !reader || reading || !(v.duration > 0) || !Number.isFinite(v.duration)) return;
    if (v.ended || (v.paused && clock.now() - pausedAt > PAUSED_MS)) return;
    openMap(); const p = nextPiece(map.known, place(), v.duration); if (!p) return;
    const mine = (reading = { id: `quiet-${Date.now()}-${++n}`, from: p.from, to: p.from + p.len }) as NonNullable<typeof reading>;
    const x = await reader.run({ id: mine.id, args: ['-hide_banner', '-nostats', '-nostdin', '-ss', p.from.toFixed(2), '-t', p.len.toFixed(2), '-i', o.path!, '-vn', '-sn', '-dn', '-map', `0:a:${o.track()}?`, '-af', `silencedetect=n=${s.db}dB:d=${FOUND_S}`, '-f', 'null', '-'] }).catch(() => null);
    if (mine.off || stopped) return; reading = null;
    // (No sound here, or a file ffmpeg cannot read: mpv's own level when it plays; one bad piece in a file that reads is passed over.)
    if (!x || x.code !== 0) { if (!map.known.length) { listen(); return; } map = { ...map, known: join([...map.known, { start: mine.from, end: mine.to }]) }; void feed(); return; }
    map = { known: join([...map.known, { start: mine.from, end: mine.to }]), quiet: join([...map.quiet, ...parseSilences(x.log, mine.from, mine.to - mine.from)]) };
    saveMap(key, map, v.duration, Date.now()); mark(); step(); void feed();
  }
  /** mpv's own level, where the file cannot be read ahead. */
  function listen(): void { if (!o.get) { none(); return; } ear.again(); askedAt = clock.now(); say('level'); o.level(true); step(); if (!timer) timer = clock.set(tick, ASK_MS); }

  async function begin(): Promise<void> {
    const my = ++turn; say('wait'); reader = o.path ? await (o.reader ?? defaultReader)().catch(() => null) : null;
    if (stopped || my !== turn) return;
    if (reader) { say('map'); void feed(); step(); } else listen();
  }
  function end(): void { turn++; drop(); key = ''; map = { known: [], quiet: [] }; mark(); o.level(false); say('off'); step(); }

  const on: [string, () => void][] = [
    ['timeupdate', () => { stalled = false; last = { t: v.currentTime, at: clock.now() }; if (how === 'map') openMap(); step(); if (how === 'map' && !reading && knownTo(map.known, last.t) < Math.min(v.duration - 1, last.t + AHEAD_S / 2)) void feed(); }],
    ['ratechange', () => { if (!writing) step(); }],
    ['pause', () => { pausedAt = clock.now(); step(); }], ['ended', step], ['emptied', step], ['waiting', () => { stalled = true; step(); }],
    ['playing', () => { stalled = false; last = { t: v.currentTime, at: clock.now() }; step(); void feed(); }],
    ['play', () => { last = { t: v.currentTime, at: clock.now() }; step(); void feed(); }],
    ['seeking', () => { const mine = own; own = false; last = { t: v.currentTime, at: clock.now() }; boost.seeked(); ear.jumped(); if (!mine) cutDone = NaN; step();
      // (Read on from there: a piece on its way that this place is neither in nor heading for is let go.)
      if (how === 'map' && reading) { const t = v.currentTime; if (!(t >= reading.from - 1 && t < reading.to) && Math.abs(knownTo(map.known, t) - reading.from) > 1) { drop(); void feed(); } } else void feed(); }],
    ['seeked', () => { last = { t: v.currentTime, at: clock.now() }; step(); }], ['durationchange', () => void feed()],
  ];
  for (const [e, f] of on) v.addEventListener(e, f);
  if (s.on) void begin();
  return {
    refresh() {
      const was = s; s = silenceSet(getPrefs()); if (stopped) return;
      if (s.on !== was.on) { if (s.on) void begin(); else end(); return; }
      if (!s.on) return;
      if (how === 'map') { openMap(); mark(); void feed(); }
      step();
    },
    saved: () => (o.before ?? 0) + boost.saved,
    // (The level filter taken out too: a phone's one mpv goes on to the next file.)
    stop() { if (stopped) return; drop(); if (how === 'level') o.level(false); say('off'); step(); stopped = true; turn++; clock.clear(timer); for (const [e, f] of on) v.removeEventListener(e, f); setBoosted(v, null); },
  };
}
