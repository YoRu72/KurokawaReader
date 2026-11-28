// Capture on the web build: the batch handed over as one zip (stored, not compressed — the pictures are compressed
// already). Pure: the bytes of a zip from names and bytes; UTF-8 names (flag bit 11), so Arabic names stay right.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array): number { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function zipStore(files: { name: string; bytes: Uint8Array }[], when = new Date()): Uint8Array {
  const enc = new TextEncoder(); const dosT = ((when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1)) & 0xffff; const dosD = (((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate()) & 0xffff;
  const locals: Uint8Array[] = []; const centrals: Uint8Array[] = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name); const crc = crc32(f.bytes); const L = new DataView(new ArrayBuffer(30));
    L.setUint32(0, 0x04034b50, true); L.setUint16(4, 20, true); L.setUint16(6, 0x0800, true); L.setUint16(8, 0, true); L.setUint16(10, dosT, true); L.setUint16(12, dosD, true); L.setUint32(14, crc, true); L.setUint32(18, f.bytes.length, true); L.setUint32(22, f.bytes.length, true); L.setUint16(26, nm.length, true); L.setUint16(28, 0, true);
    const C = new DataView(new ArrayBuffer(46));
    C.setUint32(0, 0x02014b50, true); C.setUint16(4, 20, true); C.setUint16(6, 20, true); C.setUint16(8, 0x0800, true); C.setUint16(10, 0, true); C.setUint16(12, dosT, true); C.setUint16(14, dosD, true); C.setUint32(16, crc, true); C.setUint32(20, f.bytes.length, true); C.setUint32(24, f.bytes.length, true); C.setUint16(28, nm.length, true); C.setUint32(42, off, true);
    locals.push(new Uint8Array(L.buffer), nm, f.bytes); centrals.push(new Uint8Array(C.buffer), nm); off += 30 + nm.length + f.bytes.length;
  }
  const csize = centrals.reduce((a, b) => a + b.length, 0); const E = new DataView(new ArrayBuffer(22));
  E.setUint32(0, 0x06054b50, true); E.setUint16(8, files.length, true); E.setUint16(10, files.length, true); E.setUint32(12, csize, true); E.setUint32(16, off, true);
  const parts = [...locals, ...centrals, new Uint8Array(E.buffer)]; const out = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let k = 0; for (const p of parts) { out.set(p, k); k += p.length; } return out;
}
/** The files of a zip this app made (stored entries, read by their local headers): the web build's results shown again. */
export function unzipStore(z: Uint8Array): { name: string; bytes: Uint8Array }[] {
  const dv = new DataView(z.buffer, z.byteOffset, z.byteLength); const dec = new TextDecoder(); const out: { name: string; bytes: Uint8Array }[] = []; let o = 0;
  while (o + 30 <= z.length && dv.getUint32(o, true) === 0x04034b50) {
    const method = dv.getUint16(o + 8, true); const size = dv.getUint32(o + 18, true); const nl = dv.getUint16(o + 26, true), xl = dv.getUint16(o + 28, true);
    const name = dec.decode(z.subarray(o + 30, o + 30 + nl)); const at = o + 30 + nl + xl; if (at + size > z.length) break;
    if (method === 0) out.push({ name, bytes: z.slice(at, at + size) }); o = at + size;
  }
  return out;
}
