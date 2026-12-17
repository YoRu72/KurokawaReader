// The reader's own key bindings in mpv's input.conf form (Settings → Player → Decoding → «input.conf»): «KEY command
// args…» a line, «#» a comment. While a video plays on mpv, a key the file binds runs its command before the player's
// own keys (a keyboard or a TV remote on the phone, a computer's keys): `set`, `add`, `cycle`, `cycle-values` and
// `multiply` are done here through mpv's properties; any other command is sent to mpv as written (the phone's mpv runs
// any; a computer's shell only the few it allows). mpv draws no key itself here, so this is how its bindings apply.
import type { MpvControl } from './mpv';

export type Binding = { key: string; cmd: string[] };
/** mpv's name for a key: «a», «A», «SPACE», «RIGHT», «Ctrl+s», «Alt+ENTER», «F5»… (Shift folded into the letter's case). */
export function keyName(e: { key: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean }): string | null {
  const NAMED: Record<string, string> = { ' ': 'SPACE', ArrowRight: 'RIGHT', ArrowLeft: 'LEFT', ArrowUp: 'UP', ArrowDown: 'DOWN', Enter: 'ENTER', Escape: 'ESC', Backspace: 'BS', Tab: 'TAB', Delete: 'DEL', Insert: 'INS', Home: 'HOME', End: 'END', PageUp: 'PGUP', PageDown: 'PGDWN', MediaPlayPause: 'PLAYPAUSE', MediaTrackNext: 'NEXT', MediaTrackPrevious: 'PREV', MediaStop: 'STOP', AudioVolumeUp: 'VOLUME_UP', AudioVolumeDown: 'VOLUME_DOWN', AudioVolumeMute: 'MUTE' };
  let k = NAMED[e.key] ?? (/^F\d{1,2}$/.test(e.key) ? e.key : e.key.length === 1 ? e.key : null); if (!k) return null;
  const single = k.length === 1; const mods = [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.metaKey ? 'Meta' : '', e.shiftKey && !single ? 'Shift' : ''].filter(Boolean);
  if (single && e.ctrlKey && /[a-z]/i.test(k)) k = k.toLowerCase();
  return [...mods, k].join('+');
}
/** A key as written in the file, in the same form (modifiers in mpv's order, any case). */
export function normKey(raw: string): string {
  const m = /^((?:[A-Za-z]+\+)*)(.+)$/.exec(raw.trim()); if (!m) return raw;
  const mods = new Set(m[1].split('+').filter(Boolean).map((x) => x.toLowerCase())); let k = m[2].length > 1 ? m[2].toUpperCase() : m[2]; const single = k.length === 1;
  if (single && mods.has('ctrl')) k = k.toLowerCase(); else if (single && mods.has('shift')) k = k.toUpperCase();
  return [mods.has('ctrl') ? 'Ctrl' : '', mods.has('alt') ? 'Alt' : '', mods.has('meta') ? 'Meta' : '', mods.has('shift') && !single ? 'Shift' : '', k].filter(Boolean).join('+');
}
/** mpv's words split as its input.conf does: spaces between, quotes kept together. */
export function words(s: string): string[] { const out: string[] = []; const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g; let m: RegExpExecArray | null; while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] ?? m[3]); return out; }
/** The file read: each binding (a later line for the same key wins); lines with no command, or «ignore», skipped. */
export function parseInputConf(text: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const line of (text ?? '').split('\n')) { const l = line.replace(/\s+#.*$/, '').trim(); if (!l || l.startsWith('#')) continue; const w = words(l); if (w.length < 2) continue; const k = normKey(w[0]); const cmd = w.slice(1).filter((x) => !/^(no-osd|osd-\w+|raw|repeatable|async|sync)$/.test(x)); if (!cmd.length || cmd[0] === 'ignore') { out.delete(k); continue; } out.set(k, cmd); }
  return out;
}
/** Lines that bind nothing mpv would run here (a key it cannot name, no command). */
export function badLines(text: string): number { let n = 0; for (const line of (text ?? '').split('\n')) { const l = line.replace(/\s+#.*$/, '').trim(); if (!l || l.startsWith('#')) continue; if (words(l).length < 2) n++; } return n; }

const num = (v: string | null): number => Number(v ?? NaN);
/** A binding's command run on mpv. */
export async function runCommand(mpv: MpvControl, cmd: string[]): Promise<void> {
  const [c, prop, ...rest] = cmd;
  if (c === 'set' && prop && rest.length) { mpv.set(prop, rest.join(' ')); return; }
  if ((c === 'add' || c === 'multiply') && prop) { const now = num(await mpv.get(prop)); const by = rest.length ? Number(rest[0]) : 1; if (Number.isFinite(now) && Number.isFinite(by)) mpv.set(prop, String(Math.round((c === 'add' ? now + by : now * by) * 1000) / 1000)); return; }
  if (c === 'cycle' && prop) { const now = await mpv.get(prop); if (now === 'yes' || now === 'no') mpv.set(prop, now === 'yes' ? 'no' : 'yes'); else await mpv.exec(...cmd).catch(() => undefined); return; }
  if (c === 'cycle-values' && prop && rest.length) { const now = await mpv.get(prop); const i = rest.indexOf(now ?? ''); mpv.set(prop, rest[(i + 1) % rest.length]); return; }
  await mpv.exec(...cmd).catch(() => undefined);
}
/** The bindings for this play: a key event in, true when a binding ran (the player's own key then does nothing). */
export function bindKeys(text: string, mpv: MpvControl): (e: KeyboardEvent) => boolean {
  const map = parseInputConf(text);
  return (e) => { if (!map.size) return false; const k = keyName(e); const cmd = k ? map.get(k) : undefined; if (!cmd) return false; void runCommand(mpv, cmd); return true; };
}
