// A post or page read from its link: who wrote it, what it says, and its media, each marked by where it sits — the post
// itself (main), a post it quotes (quoted), or a reply / comment under it (reply). Every resolver family hands back
// this one shape; the sheet, the grabber and the Add sheet order and show it the same way.

/** Where a piece of media sits in what the link shows. */
export type MediaRole = 'main' | 'quoted' | 'reply';
export type MediaKind = 'image' | 'video' | 'gif';

/** One quality of a video, best first in `LinkMedia.variants`. */
export interface LinkVariant { href: string; /** The Video add-on's own name for this quality. */ id?: string; width?: number; height?: number; bitrate?: number; label?: string }

export interface LinkMedia {
  /** The file itself (a picture at full size, a video's file), or the post's own link when only the Video add-on can
   *  fetch it (`viaVideo`). */
  href: string;
  kind: MediaKind;
  role: MediaRole;
  thumb?: string;
  width?: number; height?: number; duration?: number; size?: number;
  variants?: LinkVariant[];
  /** Only the Video add-on can save it (a segmented stream, a page its player builds). */
  viaVideo?: boolean;
  /** A file name proposed from the post (author, id, number), made safe later. */
  name?: string;
  /** For a quoted post's or a reply's media: whose it is and their text (shown in the list). */
  author?: string; text?: string;
  /** Its place inside its own post (1-based), kept so galleries keep their order. */
  n?: number;
}

export interface LinkPost {
  /** The link as given and as normalised (the one read). */
  link: string;
  family: string;
  author?: string; text?: string; time?: string;
  media: LinkMedia[];
  /** Its videos can only be fetched by the Video add-on, which is not installed (or not offered here). */
  needsAddon?: boolean;
}

/** Why a link could not be read, said in plain words by the sheet. */
export type LinkFailKind = 'signin' | 'empty' | 'refused' | 'unsupported' | 'notFound' | 'network' | 'drm' | 'needsAddon';
export class LinkError extends Error {
  constructor(public kind: LinkFailKind, public detail = '') { super(detail || kind); }
}

/** What a resolver is given: the normalised link, the parsed address, and the request it must use (paced, cancellable). */
export interface ResolveCtx {
  url: URL;
  link: string;
  get(u: string, o?: { accept?: string; json?: boolean }): Promise<{ status: number; url: string; body: string; headers: Record<string, string> }>;
  /** The base address of a family's public API (the test hook can point it at the tests' own server). */
  api(family: string, base: string): string;
  /** True once the sheet was closed: stop asking. */
  cancelled(): boolean;
}

/** A family: knows its links by host (a table) and reads one into a post. */
export interface Resolver {
  id: string;
  /** Does this family read this link (already normalised)? */
  match(url: URL): boolean;
  resolve(ctx: ResolveCtx): Promise<LinkPost>;
}
