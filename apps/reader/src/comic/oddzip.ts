// JSZip behind the comic pages' reader (shared/comic-ts/pages.ts): the zips its own directory reader cannot follow.
import type { OddZip } from '../../../../shared/comic-ts/pages';

export const oddZip: OddZip = async (file) => {
  const z = await (await import('jszip')).default.loadAsync(file);
  return { names: Object.keys(z.files).filter((n) => !z.files[n].dir), read: (n) => z.files[n].async('blob') };
};
