// Which names are archives and whether this build can open them: the part of archives.ts the downloads list needs at
// the start (its menu rows), without the rest of the add-on's code, which loads on first use.
import { ktPlugin } from './native';

const has = (o: unknown): boolean => !!(o as { archiveList?: unknown } | null | undefined)?.archiveList;
export const canArchive = (): boolean => has(window.kurokawaTools) || has(ktPlugin());
export const ARCHIVE_RE = /\.(zip|cbz|7z|rar|tar|tgz|tar\.gz|tar\.xz|txz|tar\.bz2|tbz2|gz|xz|bz2|7z\.\d{3}|zip\.\d{3}|z\d{2}|part\d+\.rar|r\d{2})$/i;
/** Formats only the phone's engine reads (read-only: list and extract; from commons-compress and xz, already in the app): .lzma (and tar.lzma), compress's .Z (and tar.Z), cpio, ar, .deb. */
/** (The compress program's .Z is upper case: a lower-case «.z» is not taken for it; the engine checks the file's own first bytes in any case.) */
export const PHONE_ARC_RE = /\.(?:lzma|tlz|taz|cpio|ar|deb)$|\.Z$/;
export const isArchiveName = (n: string): boolean => ARCHIVE_RE.test(n) || (has(ktPlugin()) && PHONE_ARC_RE.test(n));
