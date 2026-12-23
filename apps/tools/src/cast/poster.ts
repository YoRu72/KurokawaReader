// The cover a television is told of: it fetches it by itself, from the site and in the clear, so never one whose
// address carries a key (a media server's), nor one only this device can open. It shows the title without it.
export function posterFor(u: string): string {
  try {
    const x = new URL(u); if (!/^https?:$/.test(x.protocol) || /^(127\.|localhost$|\[::1\]$)/.test(x.hostname) || /\.localhost$/.test(x.hostname) || x.username || x.password) return '';
    return [...x.searchParams.keys()].some((k) => /token|key|auth|sig|pass|secret/i.test(k)) ? '' : u;
  } catch { return ''; }
}
