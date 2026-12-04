// Capture on the web build: the subtitle lines of a moment drawn onto a still in the player's plain look (the web
// build has no libass of its own outside the player; an ASS file's lines are drawn as plain text). Arabic in
// 'KT Uthman' when no font is asked for.
export interface WebCue { start: number; end: number; text: string }
let cues: WebCue[] = []; let font = '';
export function setWebCues(c: WebCue[], fam = ''): void { cues = c; font = fam; }
export function drawCues(g: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  const now = cues.filter((c) => t >= c.start && t < c.end); if (!now.length) return;
  const size = Math.max(14, Math.round(h * 0.058)); g.save(); g.textAlign = 'center'; g.textBaseline = 'bottom';
  g.font = `600 ${size}px ${font ? `"${font}", ` : ''}'KT Uthman', 'Inter', system-ui, sans-serif`; g.lineJoin = 'round'; g.lineWidth = Math.max(2, size / 8);
  const lines = now.flatMap((c) => c.text.replace(/\{[^}]*\}/g, '').replace(/\\N/gi, '\n').split('\n')).filter((x) => x.trim());
  let y = h - Math.round(h * 0.06);
  for (const line of lines.reverse()) { g.strokeStyle = 'rgba(0,0,0,.9)'; g.strokeText(line, w / 2, y); g.fillStyle = '#fff'; g.fillText(line, w / 2, y); y -= Math.round(size * 1.3); }
  g.restore();
}
