// Text packed small (gzip) and read again, by the web view itself. Where it cannot (a very old one), `canPack` says so and
// whoever keeps something keeps it as it is.
export const canPack = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
type Pipe = ReadableWritablePair<Uint8Array, Uint8Array>;
export const packing = (): Pipe => new CompressionStream('gzip') as unknown as Pipe;
export const unpacking = (): Pipe => new DecompressionStream('gzip') as unknown as Pipe;
export const pack = async (text: string): Promise<Uint8Array<ArrayBuffer>> => new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(packing())).arrayBuffer());
export const unpack = (b: Uint8Array<ArrayBuffer> | Blob): Promise<string> => new Response(new Blob([b]).stream().pipeThrough(unpacking())).text();
/** Its first two bytes say it is packed. */
export const isPacked = async (b: Blob): Promise<boolean> => { const u = new Uint8Array(await b.slice(0, 2).arrayBuffer()); return u[0] === 0x1f && u[1] === 0x8b; };
