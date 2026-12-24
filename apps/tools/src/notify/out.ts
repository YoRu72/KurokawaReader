// Where a notice leaves the page: the phone (KtNotify.java), the computer's shell (notifier.rs), or a browser's own
// notifications. Each says what it can do; the teller asks no further.
import { ktPlugin, listen, nativePlatform } from '../native';
import { ACTS, KINDS, type ActId, type Kind } from './rules';
import type { Batch, Coming } from './teller';

/** `at`: when, for one that was pressed while no page ran. */
export interface Tap { id: string; act: ActId; at?: number }
/** `kinds`: those switched off in the system itself. `asked`: whether the system would still ask (else only its settings help). */
export interface Access { granted: boolean; kinds: Kind[]; settings: boolean }
/** Names, words and choices the other side needs while no page runs. */
export interface Sent { names: Record<Kind | 'running', string>; groups: Record<'library' | 'downloads' | 'app', string>; words: Record<string, string>; lock: boolean; hide: boolean; off: Kind[]; quiet: { on: boolean; from: number; to: number }; digest: { on: boolean; at: number }; rtl: boolean; /** This place's clock against the world's, in minutes. */ tz: number }
export interface Out {
  name: 'android' | 'desk' | 'web' | 'none';
  /** It tells of finished and failed downloads by itself while the app is not in front. */ downloads: boolean;
  show(b: Batch): Promise<void>; gone(ids: string[]): Promise<void>; access(ask?: boolean): Promise<Access>;
  send?(s: Sent): Promise<void>; later?(l: Coming[]): Promise<void>;
  /** What was pressed, swiped away, or shown by the phone alone, while no page ran. */ take(): Promise<{ taps: Tap[]; shown: string[]; away: string[] }>;
  onTap(f: (t: Tap[]) => void, away?: (ids: string[]) => void): void; settings?(kind?: Kind): Promise<void>;
}
export const taps = (x: unknown): Tap[] => (Array.isArray(x) ? x.filter((t): t is Tap => !!t && typeof t.id === 'string' && /^[a-z]+\.[A-Za-z0-9._:-]{1,120}$/.test(t.id) && ACTS.includes(t.act)).map((t) => ({ id: t.id, act: t.act, ...(typeof t.at === 'number' ? { at: t.at } : {}) })) : []);
const names = (x: unknown): string[] => (Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []);
const blockedOf = (x: unknown): Kind[] => (Array.isArray(x) ? KINDS.filter((k) => x.includes(k)) : []);

interface Phone {
  noteShow(b: Batch): Promise<void>; noteGone(o: { ids: string[] }): Promise<void>; noteLater(o: { list: Coming[] }): Promise<void>; noteTake(): Promise<{ taps?: unknown; shown?: unknown; away?: unknown }>; noteWords(s: Sent): Promise<void>;
  noteState(): Promise<{ granted: boolean; blocked?: unknown }>; noteSettings(o: { kind?: Kind }): Promise<void>; notifyAccess(o: { ask?: boolean }): Promise<{ granted: boolean }>; addListener(ev: string, f: (d: unknown) => void): unknown;
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
function phone(p: Phone): Out {
  const state = async (): Promise<Access> => { const r = await p.noteState().catch(() => null) ?? await p.notifyAccess({}).catch(() => null) as { granted: boolean; blocked?: unknown } | null; return { granted: !!r?.granted, kinds: blockedOf(r?.blocked), settings: true }; };
  return {
    name: 'android', downloads: true, show: (b) => p.noteShow(b), gone: (ids) => p.noteGone({ ids }), later: (list) => p.noteLater({ list }), send: (s) => p.noteWords(s), settings: (kind) => p.noteSettings(kind ? { kind } : {}),
    // (The system's question stands over the app: answered when the app is in front again, or after a while.)
    async access(ask) { let a = await state(); if (!ask || a.granted) return a; await p.notifyAccess({ ask: true }).catch(() => null); await wait(400); for (let i = 0; i < 40 && !a.granted; i++) { a = await state(); if (!a.granted) { if (i > 2 && !document.hidden && document.hasFocus()) break; await wait(500); } } return a; },
    async take() { const r = await p.noteTake().catch(() => null); return { taps: taps(r?.taps), shown: names(r?.shown), away: names(r?.away) }; },
    onTap(f, away) { void listen<unknown>(p, 'noteAct', () => { void this.take().then((r) => { if (r.away.length) away?.(r.away); f(r.taps); }); }).catch(() => undefined); },
  };
}

interface Desk { show(b: Batch): Promise<unknown>; gone(ids: string[]): Promise<unknown>; take(): Promise<unknown>; words(s: Sent): Promise<unknown>; onAct(f: (t: unknown) => void): unknown }
/** A cover small enough to be handed over, or none: a toast shows no picture from the web, and one whose site does not
 *  allow it cannot be read here. */
async function small(url: string): Promise<string | undefined> {
  try {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.src = url; await Promise.race([img.decode(), wait(4000).then(() => { throw new Error('slow'); })]);
    const w = 96, hgt = Math.min(144, Math.round((w * img.naturalHeight) / Math.max(1, img.naturalWidth))), c = document.createElement('canvas'); c.width = w; c.height = hgt; c.getContext('2d')!.drawImage(img, 0, 0, w, hgt); return c.toDataURL('image/jpeg', 0.82);
  } catch { return undefined; }
}
function desk(d: Desk): Out {
  return {
    name: 'desk', downloads: true, async show(b) { await d.show({ ...b, notes: await Promise.all(b.notes.map(async ({ pic, ...n }) => { const p = pic && b.notes.length === 1 ? await small(pic) : undefined; return p ? { ...n, pic: p } : n; })) }); },
    async gone(ids) { await d.gone(ids); }, async send(s) { await d.words(s); }, access: async () => ({ granted: true, kinds: [], settings: false }),
    async take() { return { taps: taps(await d.take().catch(() => [])), shown: [], away: [] }; }, onTap(f) { d.onAct((x) => { const l = taps(Array.isArray(x) ? x : [x]); if (l.length) f(l); }); },
  };
}

function web(): Out {
  const open = new Map<string, Notification>(); let tapped: (t: Tap[]) => void = () => undefined; const may = (): boolean => typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const put = (id: string, title: string, body: string, silent: boolean, pic?: string): void => { try { const n = new Notification(title, { body, tag: id, silent, ...(pic ? { icon: pic } : {}) }); open.set(id, n); n.onclick = () => { window.focus(); n.close(); tapped([{ id, act: 'open' }]); }; n.onclose = () => { if (open.get(id) === n) open.delete(id); }; } catch { /* not here */ } };
  return {
    name: 'web', downloads: false,
    // (No groups there: one of its own, or the one that holds them together. A change without news draws nothing anew.)
    async show(b) { if (!may() || !b.ring) return; if (b.sum) put(b.sum.id, b.sum.title, [b.sum.text, ...b.sum.lines.slice(0, 3)].join('\n'), b.silent); else if (b.notes[0]) { const n = b.notes[0]; put(n.id, n.title, n.text, b.silent, n.pic); } },
    async gone(ids) { for (const id of ids) open.get(id)?.close(); },
    async access(ask) { if (typeof Notification === 'undefined') return { granted: false, kinds: [], settings: false }; if (ask && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* refused */ } } return { granted: may(), kinds: [], settings: false }; },
    take: async () => ({ taps: [], shown: [], away: [] }), onTap(f) { tapped = f; },
  };
}
let one: Out | null = null;
export function out(): Out {
  if (one) return one; const p = nativePlatform(), k = ktPlugin() as unknown as Phone | null, d = (window.kurokawaTools as unknown as { notes?: Desk } | undefined)?.notes;
  return (one = p === 'android' && k ? phone(k) : d?.gone ? desk(d) : web());
}
