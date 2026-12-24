// What db.ts, which every page starts with, and the modules that look after its size have to agree on.
/** Entries kept with the time they were written (db.ts STAMPED), let go oldest first (metaTrim.ts). */
export const STAMPS: readonly string[] = ['capture:thumb2:', 'capture:scan:', 'subtr:', 'alm:'];
/** The manga library's records written since their sizes were last looked at (manga/ownRoom.ts). */
export const touched = new Set<string>(); export const OWN = /^mg[lc]:/;
