// The small pages beside a section (#/scenes, #/space), each in its own file and loaded when opened.
export async function extraView(page: 'scenes' | 'space', q?: string): Promise<HTMLElement & { dispose?: () => void }> {
  if (page === 'space') return (await import('./space')).spaceView();
  return (await import('./scenes')).scenesView(q);
}
