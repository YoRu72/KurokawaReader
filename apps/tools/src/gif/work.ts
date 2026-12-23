// GIF — a work folder of one job (a GIF being made, a preview): the files ffmpeg reads and writes on the way, removed
// all at once when the job is done with. On a computer `<temp>/kurokawa-clip/<name>`, on a phone the app's cache.
import type { CaptureIO } from '../capture/io';
import type { PlanFile } from './plan';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const parent = (p: string): string => p.replace(/[\\/][^\\/]*$/, '');
export interface Work { dir: string; put(name: string, data: string | Uint8Array): Promise<string>; /** The arguments with each file written and the folder in place of «{work}». */ fill(args: string[], files: PlanFile[], more?: Record<string, string>): Promise<string[]>; drop(): Promise<void> }

export async function workFolder(io: CaptureIO, name: string): Promise<Work> {
  const sub = name.replace(/[^\w-]/g, '_').slice(0, 80);
  const put = (n: string, data: string | Uint8Array) => io.tempBytes(n, typeof data === 'string' ? bytes(data) : data, sub);
  // (`.nomedia`: a phone's gallery keeps out of the folder.)
  const dir = parent(await put('.nomedia', '\n'));
  return {
    dir, put,
    async fill(args, files, more = {}) {
      // (ffmpeg reads a picture's name as a pattern: a % of the folder's own is written twice.)
      const m: Record<string, string> = { '{work}': dir.replace(/%/g, '%%'), ...more }; for (const f of files) m[f.token] = await put(f.name, f.text);
      return args.map((a) => { for (const [k, v] of Object.entries(m)) if (a.startsWith(k)) return v + a.slice(k.length); return a; });
    },
    drop: () => io.dropTemp(dir).catch(() => undefined),
  };
}
