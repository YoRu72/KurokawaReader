// Every number about asking extensions, in one place: how many questions at once, how long one may take, how many are asked
// before it is enough. By device and by what the connection costs. Nothing here asks, waits or keeps anything. The engine
// has its own of the same meaning (core/kt-manga, net/Places.kt): pace and places per site are its duty.
// (Most are first guesses, to be tuned here and nowhere else.)

/** Who waits for the answer: `open` the reader's tap · `seen` what is on the screen · `next` what they will want in a
 *  moment · `later` the app's own work. */
export type Lane = 'open' | 'seen' | 'next' | 'later';
export const LANES: readonly Lane[] = ['open', 'seen', 'next', 'later'];
export interface Device {
  phone: boolean; /** It says itself that it has little memory. */ short?: boolean;
  /** Doors of the engine for questions; 0: it does not say (an older one), so there is one, for everything. */ ports?: number;
}
export interface Line { counted?: boolean; saver?: boolean; low?: boolean }

const SECOND = 1000;
/** A page keeps six connections to one door. What is sent beyond that waits in the browser, unseen, and loses its time there. */
const PER_DOOR = 6;

export interface Places {
  /** Questions at once. */ all: number;
  /** Of these kept free for `open`. */ kept: number;
  /** Connections there are: a question whose place was given on still holds one. */ wires: number;
  /** At most for each lane, while something is `open`, and while nothing is. */
  most: Record<Lane, number>; alone: Record<Lane, number>;
  /** Pictures of covers under way at once; `reading`: while a chapter opens. */ covers: number; reading: number;
}
/** With one door for everything the places kept for a tap are never lent: every connection could be taken by a search, and
 *  the tap would wait in the browser. With doors enough a search may have them all, and a tap still begins at once. */
export function places({ phone, short, ports = 0 }: Device): Places {
  if (!ports) { const kept = 2, rest = PER_DOOR - kept; return { all: PER_DOOR, kept, wires: PER_DOOR, most: { open: PER_DOOR, seen: rest, next: 3, later: 2 }, alone: { open: PER_DOOR, seen: rest, next: 3, later: 3 }, covers: 3, reading: 0 }; }
  const wires = ports * PER_DOOR, covers = PER_DOOR, reading = PER_DOOR;
  if (phone && short) return { all: 4, kept: 1, wires, most: { open: 4, seen: 3, next: 2, later: 1 }, alone: { open: 4, seen: 4, next: 2, later: 2 }, covers, reading };
  return phone ? { all: 8, kept: 2, wires, most: { open: 8, seen: 6, next: 3, later: 2 }, alone: { open: 8, seen: 8, next: 3, later: 3 }, covers, reading }
    : { all: 16, kept: 4, wires, most: { open: 16, seen: 12, next: 6, later: 5 }, alone: { open: 16, seen: 16, next: 6, later: 6 }, covers, reading };
}

/** How it goes with the device just now, as its shell and the page tell (conn.ts). */
export interface Strain {
  /** The system calls it hot: 1 it holds back a little already, 2 it is slowed, 3 it may close things. */ heat?: 0 | 1 | 2 | 3;
  /** The battery saver is on. */ saving?: boolean;
  /** The app is not what is seen: another is, or the screen is off. */ away?: boolean;
  /** Processors, as many as it says (a phone that says little, or nothing, is taken for a common one). */ cores?: number;
  /** The way to the network is a narrow one. */ slow?: boolean;
}
/** Extensions asked at once by everybody together (asks.ts): `seen` while a screen waits for them, `later` of these at most
 *  for what nobody waits for. A weak phone, a hot one, one that saves its battery or hangs on a thin line gets fewer. */
export function bears(d: Device, { heat = 0, saving, away, cores, slow }: Strain = {}, line: Line = {}): { seen: number; later: number } {
  if (!d.phone) return { seen: 16, later: 6 }; let seen = d.short || (cores ?? 8) <= 4 ? 4 : (cores ?? 8) < 8 ? 6 : 8, later = 3;
  if (heat >= 1) later = 1; if (heat >= 2) seen = Math.ceil(seen / 2); if (heat >= 3) { seen = 2; later = 0; } if (saving) { seen = Math.min(seen, 4); later = Math.min(later, 1); } if (slow || line.saver) seen = Math.min(seen, 4);
  if (away) seen = later = Math.min(later, 2); return { seen, later: Math.min(later, seen) };
}

/** How long, from the moment the engine begins with a question. */
export const CLOCK = {
  /** Then its place goes to the next one; the answer is still welcome until `welcome`, on a connection nobody needs. */
  list: 10 * SECOND, chapters: 20 * SECOND, pages: 30 * SECOND, welcome: 30 * SECOND,
  /** The first question to an extension in a run of the app: it is fetched, checked and loaded before it can answer. */ first: 40 * SECOND, /** … and is not given up for others before. */ least: 20 * SECOND,
  /** An answer serves everybody who asks the same for so long. */ keep: 60 * SECOND,
  /** `open` counts as busy for so long after its last answer: who has tapped once taps again. */ after: 10 * SECOND,
  /** An engine that has ended is waited for. */ back: 60 * SECOND,
} as const;
/** At one site at once; for the app's own work, and the time between two of those. */
export const SITE = { lists: 2, later: 1, gap: 2 * SECOND, pictures: 4, /** (The engine's, where the extension sets no pace.) */ perSecond: 2 } as const;
/** When a source counts as ill, and for how long it is left alone (sourceHealth.ts). */
export const HEALTH = {
  strikes: 3, /** Another site answered within so long, before or after: it was not our connection. */ proof: 60 * SECOND, /** One strike at a time. */ apart: 60 * SECOND,
  rests: [15 * 60, 2 * 3600, 12 * 3600, 24 * 3600, 3 * 24 * 3600, 7 * 24 * 3600].map((s) => s * SECOND),
  /** A site that shows a check, or wants a sign-in, for that kind of question. */ check: 10 * 60 * SECOND,
  /** Dead: so long without an answer, and so many looks. */ dead: { days: 14, looks: 5 },
  write: 5 * SECOND,
} as const;

export interface Numbers {
  /** Extensions loaded at once by the engine: while something is open, else. */ loads: number; loadsAlone: number;
  /** Class bytes it may hold. */ classBytes: number;
  /** Sources in a wave: of the first language, of the others, never asked before. */ wave: { size: number; first: number; others: number; fresh: number };
  enough: {
    title: { waves: number; sources: number }; /** No words, only filters. */ wide: { cards: number; answers: number }; /** Whole lists. */ chapters: number;
    /** Pixels across to show a cover, and the part of the largest place it is drawn in at which the hunt ends. */ cover: { show: number; part: number };
  };
  /** Goes on quietly once something was found: to so many sources, so many at a time. Null: not on this connection. With
   *  nothing found there is no limit at all. */ quietly: { to: number; at: number } | null;
  /** Extensions a search may fetch by itself; Infinity: whatever it needs. */ fetch: number;
  /** Extensions fetched ahead, so many at a time; 0: none now. */ ahead: { most: number; at: number };
  /** Places of a work: added by the app itself, kept in all. */ placesAdded: number; placesKept: number;
  /** Questions to one site in a day, for filling in and for new chapters. (Reading and taps are not counted.) */ day: { fill: number; checks: number };
  /** Bytes of what can be fetched again, those of the library's covers among them; with little room on the device. */ room: number; roomCovers: number; roomLittle: number;
}
const MB = 1048576;
export function numbers({ phone, short }: Device, { counted, saver, low }: Line = {}): Numbers {
  const free = !counted && !saver, size = phone ? 8 : 16;
  return {
    loads: phone ? 2 : 4, loadsAlone: 4, classBytes: (phone ? (short ? 5 : 9) : 28) * MB, wave: phone ? { size, first: 5, others: 2, fresh: 1 } : { size, first: 10, others: 4, fresh: 2 },
    enough: { title: { waves: 2, sources: 3 }, wide: { cards: 60, answers: phone ? 24 : 48 }, chapters: 3, cover: { show: 320, part: 0.7 } },
    quietly: free ? (phone ? { to: 40, at: 3 } : { to: 96, at: 6 }) : null, fetch: free ? Infinity : 16, ahead: free && !low ? { most: 60, at: 2 } : { most: 0, at: 0 },
    placesAdded: 3, placesKept: 24, day: phone ? { fill: 30, checks: 40 } : { fill: 60, checks: 80 }, room: (phone ? 440 : 1126) * MB, roomCovers: (phone ? 200 : 600) * MB, roomLittle: 220 * MB,
  };
}
/** MangaDex by the page itself, in a second. (The engine: three, for all its languages together.) */
export const MANGADEX = 1.5;
