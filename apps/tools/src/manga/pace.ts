export type Lane = 'open' | 'seen' | 'next' | 'later';
export const LANES: readonly Lane[] = ['open', 'seen', 'next', 'later'];
export interface Device {
  phone: boolean; short?: boolean;
  ports?: number;
}
export interface Line { counted?: boolean; saver?: boolean; low?: boolean }

const SECOND = 1000;
const PER_DOOR = 6;

export interface Places {
  all: number;
  kept: number;
  wires: number;
  most: Record<Lane, number>; alone: Record<Lane, number>;
  covers: number; reading: number;
}
export function places({ phone, short, ports = 0 }: Device): Places {
  if (!ports) { const kept = 2, rest = PER_DOOR - kept; return { all: PER_DOOR, kept, wires: PER_DOOR, most: { open: PER_DOOR, seen: rest, next: 3, later: 2 }, alone: { open: PER_DOOR, seen: rest, next: 3, later: 3 }, covers: 3, reading: 0 }; }
  const wires = ports * PER_DOOR, covers = PER_DOOR, reading = PER_DOOR;
  if (phone && short) return { all: 4, kept: 1, wires, most: { open: 4, seen: 3, next: 2, later: 1 }, alone: { open: 4, seen: 4, next: 2, later: 2 }, covers, reading };
  return phone ? { all: 8, kept: 2, wires, most: { open: 8, seen: 6, next: 3, later: 2 }, alone: { open: 8, seen: 8, next: 3, later: 3 }, covers, reading }
    : { all: 16, kept: 4, wires, most: { open: 16, seen: 12, next: 6, later: 5 }, alone: { open: 16, seen: 16, next: 6, later: 6 }, covers, reading };
}

export interface Strain {
  heat?: 0 | 1 | 2 | 3;
  saving?: boolean;
  away?: boolean;
  cores?: number;
  slow?: boolean;
}
export function bears(d: Device, { heat = 0, saving, away, cores, slow }: Strain = {}, line: Line = {}): { seen: number; later: number } {
  if (!d.phone) return { seen: 16, later: 6 }; let seen = d.short || (cores ?? 8) <= 4 ? 4 : (cores ?? 8) < 8 ? 6 : 8, later = 3;
  if (heat >= 1) later = 1; if (heat >= 2) seen = Math.ceil(seen / 2); if (heat >= 3) { seen = 2; later = 0; } if (saving) { seen = Math.min(seen, 4); later = Math.min(later, 1); } if (slow || line.saver) seen = Math.min(seen, 4);
  if (away) seen = later = Math.min(later, 2); return { seen, later: Math.min(later, seen) };
}

export const CLOCK = {
  list: 10 * SECOND, chapters: 20 * SECOND, pages: 30 * SECOND, welcome: 30 * SECOND,
  first: 40 * SECOND, least: 20 * SECOND,
  keep: 60 * SECOND,
  after: 10 * SECOND,
  back: 60 * SECOND,
} as const;
export const SITE = { lists: 2, later: 1, gap: 2 * SECOND, pictures: 4, perSecond: 2 } as const;
export const HEALTH = {
  strikes: 3, proof: 60 * SECOND, apart: 60 * SECOND,
  rests: [15 * 60, 2 * 3600, 12 * 3600, 24 * 3600, 3 * 24 * 3600, 7 * 24 * 3600].map((s) => s * SECOND),
  check: 10 * 60 * SECOND,
  dead: { days: 14, looks: 5 },
  write: 5 * SECOND,
} as const;

export interface Numbers {
  loads: number; loadsAlone: number;
  classBytes: number;
  wave: { size: number; first: number; others: number; fresh: number };
  enough: {
    title: { waves: number; sources: number }; wide: { cards: number; answers: number }; chapters: number;
    cover: { show: number; part: number };
  };
  quietly: { to: number; at: number } | null;
  fetch: number;
  ahead: { most: number; at: number };
  placesAdded: number; placesKept: number;
  day: { fill: number; checks: number };
  room: number; roomCovers: number; roomLittle: number;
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
export const MANGADEX = 1.5;
