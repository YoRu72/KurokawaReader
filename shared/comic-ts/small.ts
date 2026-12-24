// A page's picture made as large as it is shown and no larger, before it is needed and off the app's own thread: a phone
// 1080 px wide needs no 1600 px page until it is zoomed in, and a picture decoded or shrunk on the app's thread stops the
// page under the finger (as Mihon's reader leaves it to its image view, which decodes tiles in the background at the
// sample size the screen needs). One worker, one picture at a time, the page nearest to the one read first. Moving
// pictures, kinds a browser cannot make smaller here and a worker that cannot be had give null: shown as they are.

/** The picture at the size asked for (none for 0), a copy of at most 256 px for finding its borders (from the same decoding), its own size. */
export interface Small { fit: ImageBitmap | null; tiny: ImageBitmap; w: number; h: number }
interface Ask { blob: () => Promise<Blob>; scale: number; far: () => number; done: (x: Small | null) => void }

// (Text, for the worker has no file of its own: two apps build this folder, each in its way.)
const CODE = `const word=(u,s,n)=>{a:for(let i=0;i<Math.min(n,u.length-s.length);i++){for(let k=0;k<s.length;k++)if(u[i+k]!==s.charCodeAt(k))continue a;return i}return -1};
const still=async(b)=>{const u=new Uint8Array(await b.slice(0,65536).arrayBuffer());if(u[0]===255&&u[1]===216)return true;if(u[0]===137&&u[1]===80){const a=word(u,'acTL',u.length),d=word(u,'IDAT',u.length);return a<0||(d>=0&&d<a)}if(word(u,'RIFF',1)===0&&word(u,'WEBP',9)===8)return word(u,'VP8X',13)!==12||!(u[20]&2);return false};
onmessage=async(e)=>{const {blob,scale}=e.data;try{if(!await still(blob)){postMessage(null);return}
const f=await createImageBitmap(blob),w=f.width,h=f.height,at=(s)=>({resizeWidth:Math.max(1,Math.round(w*s)),resizeHeight:Math.max(1,Math.round(h*s)),resizeQuality:'high'});
const fit=scale?await createImageBitmap(f,at(scale)):null,t=Math.min(1,Math.max(256/Math.max(w,h),48/Math.min(w,h))),tiny=await createImageBitmap(fit||f,at(t));
f.close();postMessage({fit,tiny,w,h},fit?[fit,tiny]:[tiny])}catch(x){postMessage(null)}}`;

let worker: Worker | null | undefined; const asks: Ask[] = []; let busy: Ask | null = null; let resting = 0;
function next(): void {
  if (busy) return; clearTimeout(resting);
  // (A page let go meanwhile is not asked for any more: its distance is no number.)
  for (let i = asks.length - 1; i >= 0; i--) if (!Number.isFinite(asks[i].far())) asks.splice(i, 1)[0].done(null);
  if (!asks.length) { resting = window.setTimeout(() => { worker?.terminate(); if (worker) worker = undefined; }, 60000); return; }
  asks.sort((a, b) => a.far() - b.far()); const a = (busy = asks.shift()!); const end = (x: Small | null): void => { if (busy !== a) { x?.fit?.close(); x?.tiny.close(); return; } busy = null; a.done(x); next(); };
  a.blob().then((blob) => {
    if (!worker) { end(null); return; } worker.onmessage = (e: MessageEvent<Small | null>) => end(e.data);
    worker.onerror = (e) => { e.preventDefault(); worker?.terminate(); worker = null; end(null); }; worker.postMessage({ blob, scale: a.scale });
  }).catch(() => end(null));
}
/** The page's picture `scale` times its own size (0: only the copy for its borders); `far`: how far its page is from the one read now, NaN once it is let go. */
export function small(blob: () => Promise<Blob>, scale: number, far: () => number): Promise<Small | null> {
  if (worker === undefined) { try { const u = URL.createObjectURL(new Blob([CODE], { type: 'text/javascript' })); worker = new Worker(u); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch { worker = null; } }
  if (!worker) return Promise.resolve(null);
  return new Promise((done) => { asks.push({ blob, scale, far, done }); next(); });
}
