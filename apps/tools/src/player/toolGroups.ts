// The Tools sheet's groups: every tool of the registry (controls.ts) under the heading it belongs to, in the order shown.
// Pure (tests/pcwork.cjs checks that each tool has one group); a tool added later without one goes under the last.
export type ToolGroup = 'playback' | 'picture' | 'sound' | 'marks' | 'file';
export const TOOL_GROUPS: [ToolGroup, string[]][] = [
  ['playback', ['speed', 'sleep', 'repeat', 'shuffle', 'skip', 'autoskip', 'jump', 'background', 'mini', 'pip', 'lock']],
  ['picture', ['aspect', 'zoom', 'quality', 'ambient', 'rotation', 'flipH', 'flipV', 'decoder', 'rtx']],
  ['sound', ['subs', 'audio', 'silence']],
  ['marks', ['chapters', 'chapter', 'bookmark', 'ab', 'frames', 'cut', 'cliplast', 'shot', 'capture', 'copyTime']],
  ['file', ['episodes', 'streams', 'download', 'info', 'stats', 'keys']],
];
/** The tools there are now, by group; empty groups left out. */
export function groupTools<T extends { id: string }>(tools: T[]): [ToolGroup, T[]][] {
  const left = new Map(tools.map((x) => [x.id, x]));
  const out = TOOL_GROUPS.map(([g, ids]): [ToolGroup, T[]] => [g, ids.flatMap((id) => { const x = left.get(id); left.delete(id); return x ? [x] : []; })]);
  out[out.length - 1][1].push(...left.values());
  return out.filter(([, xs]) => xs.length);
}
