// Fonts embedded in a styled subtitle itself (its [Fonts] part: «fontname: x.ttf», then the file UU-encoded as
// libass reads it — each character's code less 33 is six bits; four make three bytes, a last group of two or three
// makes one or two). libass (mpv, JASSUB) draws them by itself; read here only so the fonts report counts them as the
// file's own and no source is asked for them. Pure.

/** Each font file of the [Fonts] part: its file name and its bytes. */
export function assSectionFonts(ass: string): { name: string; bytes: Uint8Array }[] {
  const out: { name: string; bytes: Uint8Array }[] = []; let inFonts = false; let name = ''; let data: string[] = [];
  const end = () => { if (name && data.length) { const b = uudecode(data.join('')); if (b.length > 12) out.push({ name, bytes: b }); } name = ''; data = []; };
  for (const raw of ass.split('\n')) {
    const line = raw.replace(/\r$/, '');
    const sec = /^\s*\[(.+)\]\s*$/.exec(line); if (sec) { if (inFonts) end(); inFonts = sec[1].trim().toLowerCase() === 'fonts'; continue; }
    if (!inFonts) continue;
    const fn = /^fontname:\s*(.+)$/i.exec(line); if (fn) { end(); name = fn[1].trim(); continue; }
    if (name && line.trim()) data.push(line.trim());
  }
  if (inFonts) end();
  return out;
}
function uudecode(s: string): Uint8Array {
  const n = s.length; const size = Math.floor(n / 4) * 3 + (n % 4 === 2 ? 1 : n % 4 === 3 ? 2 : 0); const o = new Uint8Array(size); let k = 0;
  const v = (i: number) => (s.charCodeAt(i) - 33) & 63;
  let i = 0;
  for (; i + 4 <= n; i += 4) { const x = (v(i) << 18) | (v(i + 1) << 12) | (v(i + 2) << 6) | v(i + 3); o[k++] = (x >> 16) & 255; o[k++] = (x >> 8) & 255; o[k++] = x & 255; }
  if (n - i === 2) { o[k++] = ((v(i) << 2) | (v(i + 1) >> 4)) & 255; }
  else if (n - i === 3) { const x = (v(i) << 12) | (v(i + 1) << 6) | v(i + 2); o[k++] = (x >> 10) & 255; o[k++] = (x >> 2) & 255; }
  return o;
}
