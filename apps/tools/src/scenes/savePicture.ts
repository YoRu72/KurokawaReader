// A picture made in the app saved where the app's other pictures go: a computer's Screenshots/<Show> under the download
// folder, a phone's gallery (Capture's own save), a browser's download. Gives the place's name, or null when the save
// says so itself.
export async function savePicture(blob: Blob, name: string, show: string, temp?: () => Promise<string>): Promise<string | null> {
  const d = window.kurokawaTools as unknown as { saveBytes?(o: { dir: string; name: string; b64: string }): Promise<{ path: string }> } | undefined;
  if (temp) { const [{ saveSelection }, path] = await Promise.all([import('../capture/saveTo'), temp()]); await saveSelection([path], undefined, 'gallery', { only: (_k, p) => p }); return null; }
  if (d?.saveBytes) { const { b64of } = await import('../capture/io'); const dir = `Screenshots/${show.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 80).replace(/[. ]+$/, '').trim() || 'Kurokawa'}`; await d.saveBytes({ dir, name, b64: b64of(new Uint8Array(await blob.arrayBuffer())) }); return dir; }
  const a = document.createElement('a'); const u = URL.createObjectURL(blob); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 20_000); return null;
}
