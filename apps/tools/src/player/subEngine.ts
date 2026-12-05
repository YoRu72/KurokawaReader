// (PLY2) How the phone's mpv is told about subtitle fonts — pure, tested alone. The fonts folder and the family go in
// the options mpv takes BEFORE it loads a file (libass reads them when it builds its renderer); a font changed while
// playing writes the family and then rebuilds the renderer by writing the same folder spelled differently (mpv drops
// a write of the same value; a new value of this option makes it build libass again, which reads the family and the
// folder anew) — the track itself is never switched off, re-selected or re-added.

/** The same folder, spelled differently (the trailing slash toggled); null when there is none. */
export function otherSpelling(dir: string | null | undefined): string | null {
  if (!dir) return null; const alt = dir.endsWith('/') ? dir.replace(/\/+$/, '') : `${dir}/`;
  return alt && alt !== dir ? alt : null;
}
/** The options for the open: the folder and the family (both slots). */
export function fontOpenOptions(family: string, dir: string | null): Record<string, string> {
  const o: Record<string, string> = {}; if (dir) o['sub-fonts-dir'] = dir; if (family) o['sub-font'] = family; return o;
}
/** The writes for a font change while playing, in order; `dirNow` is the folder as mpv has it now. */
export function fontChangeWrites(family: string, dirNow: string | null, styleOverride: string): [string, string][] {
  const w: [string, string][] = [['sub-font', family], ['secondary-sub-font', family], ['sub-ass-style-overrides', styleOverride]];
  const alt = otherSpelling(dirNow); if (alt) w.push(['sub-fonts-dir', alt]);
  return w;
}
