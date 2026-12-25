// How much room the manga section's copies may take, all of them together: one number the reader chooses, and of it a share
// for each store, so that together they cannot pass it. What they are is fetched again when it is missing; the library's own
// data (manga/tidy.ts) and the downloads are in no share. Here is only who may have how much; the page's stores look here,
// the engine is told its part whenever it starts (httpEngine.ts).
const MB = 1024 * 1024;
/** What there is to choose from (MB). */
export const ROOMS = [250, 500, 1024] as const; export type Room = (typeof ROOMS)[number];
/** In bytes. The page's: small covers of works outside the library, large pictures, and the accounts of storage/bounds.ts
 *  together. The engine's: the pictures of chapters read online, their lists, covers as their sites sent them, answers of
 *  sites, and of repositories. */
export interface Shares { small: number; large: number; quick: number; pages: number; lists: number; covers: number; web: number; repos: number }
/** (The same whatever he chooses: enough of each, and little beside the others. `lists`, `web` and `repos` stand in the engine too.) */
const SAME = { quick: 35, lists: 4, web: 20, repos: 12 };
const BY: Record<Room, { pages: number; large: number; small: number; covers: number }> = { 250: { pages: 90, large: 30, small: 40, covers: 16 }, 500: { pages: 200, large: 80, small: 80, covers: 60 }, 1024: { pages: 480, large: 180, small: 160, covers: 120 } };
export const sharesOf = (r: Room): Shares => Object.fromEntries(Object.entries({ ...SAME, ...BY[r] }).map(([k, n]) => [k, n * MB])) as unknown as Shares;

// (`kt.tmp`: this device's, in no backup.)
const AT = 'kt.tmp.mangaRoom', OLD = 'kt.tmp.mangaPictures', THERE = 'kt.tmp.mangaEngineRoom';
const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
/** (Before there was one number he chose the room for covers alone: whoever gave them the most gets the most.) */
export function room(): Room { const n = Number(read(AT) ?? (read(OLD) === '500' ? 1024 : 500)); return ROOMS.find((r) => r === n) ?? 500; }
export const shares = (): Shares => sharesOf(room());
export function setRoom(r: Room): void { try { localStorage.setItem(AT, String(r)); localStorage.removeItem(OLD); } catch { /* full */ } }

/** What the engine's copies took when it was asked last (bytes): it is not always there to be asked. */
export const engineRoom = (): number => Number(read(THERE)) || 0;
export function setEngineRoom(n: number): void { try { if (n > 0) localStorage.setItem(THERE, String(n)); else localStorage.removeItem(THERE); } catch { /* full */ } }
