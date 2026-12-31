// What a comic's archive says of it (ComicInfo.xml, as ComicRack, Komga, Kavita and Mihon write it): its series and number,
// its writer, language and direction. Read from the end of the file and that one entry; null when there is none to follow.
import type { BookMeta } from '../formats/types';

type Info = Pick<BookMeta, 'author' | 'language' | 'series' | 'rtl'>;

async function xmlOf(file: Blob): Promise<string | null> {
  const from = Math.max(0, file.size - 65557); const tail = new DataView(await file.slice(from).arrayBuffer());
  let end = tail.byteLength - 22; while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return null;
  const size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true); if (at + size > file.size) return null;
  const cd = new DataView(await file.slice(at, at + size).arrayBuffer());
  for (let p = 0; p + 46 <= cd.byteLength && cd.getUint32(p, true) === 0x02014b50;) {
    const len = cd.getUint16(p + 28, true); const name = new TextDecoder().decode(new Uint8Array(cd.buffer, p + 46, len));
    if (/^(?:[^/]+\/)?comicinfo\.xml$/i.test(name)) {
      const method = cd.getUint16(p + 10, true), packed = cd.getUint32(p + 20, true), local = cd.getUint32(p + 42, true);
      // (Protected, or far larger than such a file is: left. The size it states may be a lie: by the packed one too.)
      if (cd.getUint16(p + 8, true) & 1 || Math.max(cd.getUint32(p + 24, true), packed * (method ? 40 : 1)) > 4e6) return null;
      const head = new DataView(await file.slice(local, local + 30).arrayBuffer());
      const start = local + 30 + head.getUint16(26, true) + head.getUint16(28, true); const raw = file.slice(start, start + packed);
      if (method === 0) return raw.text();
      return method === 8 ? new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw' as CompressionFormat))).text() : null;
    }
    p += 46 + len + cd.getUint16(p + 30, true) + cd.getUint16(p + 32, true);
  }
  return null;
}

export async function comicInfo(file: Blob): Promise<Info> {
  const xml = await xmlOf(file).catch(() => null); if (!xml) return {};
  const doc = new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'application/xml'); if (doc.querySelector('parsererror')) return {};
  const of = (tag: string) => [...doc.documentElement.children].find((e) => e.localName === tag)?.textContent?.trim() || undefined;
  const num = (s?: string) => { const n = s ? Number(s) : NaN; return Number.isFinite(n) && n >= 0 ? n : undefined; };
  const name = of('Series'); const vol = num(of('Volume'));
  // (A volume of 1000 and more is the year a series began, as ComicRack writes it.)
  const index = num(of('Number')) ?? (vol !== undefined && vol < 1000 ? vol : undefined);
  const manga = of('Manga');
  return { author: of('Writer'), language: of('LanguageISO'), series: name ? (index === undefined ? { name } : { name, index }) : undefined, rtl: manga === 'YesAndRightToLeft' ? true : manga === 'No' ? false : undefined };
}
