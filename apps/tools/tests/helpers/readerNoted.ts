// In the place of views/manga/reader.ts on a test page that only looks at where a list leads (mangaPageServe.cjs): the
// reader is not opened, its own address is gone to instead, so the chapter, the release and the page can be read off it.
import { navigate } from '../../src/router';
import type { openReader as real } from '../../src/views/manga/reader';

export const openReader: typeof real = (o) => {
  const q = new URLSearchParams({ ...(o.release ? { release: o.release } : {}), ...(o.page ? { page: String(o.page) } : {}) }).toString();
  navigate(`/manga/read/${encodeURIComponent(o.work)}/${encodeURIComponent(o.chapter)}${q ? `?${q}` : ''}`);
};
/** Nothing is ever open in it here. */
export const isOpen = (): boolean => false;
