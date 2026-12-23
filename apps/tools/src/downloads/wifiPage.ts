// The page of «Share over Wi-Fi» that the other device opens: one self-contained HTML file in the app's language,
// handed to the server as a template (native/android/KtShareServer.java, desktop-tauri/src-tauri/src/sharelogic.rs),
// which puts the files in for each visit. Its marks: <!--row-->…<!--/row--> once per file, in it <!--dir-->, <!--play-->
// and <!--open--> kept only where they fit; <!--many--> kept with more than one file; {{count}}, {{total}}, {{zip}},
// {{up}}, and in a row {{name}}, {{dir}}, {{size}}, {{get}}, {{view}} (escaped by the server). Downloading works without
// its script, which sends files back (when the app allows it), and says when the share has ended.

export interface WifiPageText {
  title: string; files: string; all: string; zip: string; play: string; open: string; get: string;
  send: string; pick: string; drop: string; sent: string; failed: string; retry: string; refused: string; full: string; ended: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const js = (s: string): string => JSON.stringify(s).replace(/</g, '\\u003c');

const ICON = {
  get: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>', play: '<path d="M7 5v14l12-7z" fill="currentColor" stroke="none"/>',
  open: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5"/>', up: '<path d="M12 21V9"/><path d="m7 14 5-5 5 5"/><path d="M5 3h14"/>',
};
const svg = (k: keyof typeof ICON): string => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

const CSS = `:root{color-scheme:light dark;--bg:#fdf7ff;--card:#fff;--line:#e2dce8;--fg:#1d1b20;--dim:#4f4a57;--pri:#6750a4;--on:#fff;--ton:#e8def8;--ont:#1d192b;--err:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#141218;--card:#211f26;--line:#36343b;--fg:#e6e0e9;--dim:#cac4d0;--pri:#d0bcff;--on:#381e72;--ton:#4a4458;--ont:#e8def8;--err:#f2b8b5}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0 auto;max-width:860px;padding:20px 16px 40px;background:var(--bg);color:var(--fg);font:16px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Arabic","Noto Sans CJK JP",sans-serif}
header{display:flex;flex-wrap:wrap;align-items:center;gap:12px 16px;margin-bottom:16px}header div{flex:1 1 220px;min-width:0}h1{font-size:22px;line-height:1.3;margin:0;font-weight:600}p{margin:0}.dim{color:var(--dim);font-size:14px}
.b{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px;padding:0 18px;border:0;border-radius:24px;background:var(--ton);color:var(--ont);font:inherit;font-size:15px;font-weight:500;text-decoration:none;cursor:pointer;white-space:nowrap}
.b.p{background:var(--pri);color:var(--on)}.b svg{flex:none}.b:focus-visible,.pick:focus-within{outline:3px solid var(--pri);outline-offset:2px}@media(hover:hover){.b:hover{filter:brightness(1.06)}}
ul{list-style:none;margin:0;padding:0;border:1px solid var(--line);border-radius:20px;background:var(--card);overflow:hidden}li{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:14px 16px}li+li{border-top:1px solid var(--line)}
.n{flex:1 1 260px;min-width:0}.n b{display:block;font-weight:500;overflow-wrap:anywhere;text-align:left}[dir=rtl] .n b{text-align:right}.n small{display:block;color:var(--dim);font-size:14px;overflow-wrap:anywhere}.a{display:flex;flex-wrap:wrap;gap:8px;margin-inline-start:auto}
section{margin-top:28px}h2{font-size:17px;font-weight:600;margin:0 0 10px}.pick{position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px 14px;padding:20px 16px;border:2px dashed var(--line);border-radius:20px}.pick.on{border-color:var(--pri)}.pick input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
.drop{display:none}@media(pointer:fine) and (min-width:600px){.drop{display:inline}}#ups{margin-top:12px}#ups .n{flex-basis:140px}#ups:empty{display:none}progress{flex:1 1 100%;width:100%;height:6px;border:0;border-radius:3px;background:var(--ton);accent-color:var(--pri);overflow:hidden}progress::-webkit-progress-bar{background:var(--ton)}progress::-webkit-progress-value{background:var(--pri)}progress::-moz-progress-bar{background:var(--pri)}
.st{color:var(--dim);font-size:14px;margin-inline-start:auto}.st.e{color:var(--err)}#end{margin:0 0 16px;padding:14px 16px;border-radius:16px;background:var(--ton);color:var(--ont)}[hidden]{display:none!important}`;

const script = (T: WifiPageText): string => `(function(){var $=function(i){return document.getElementById(i)},B=document.body,N=+B.dataset.n,up=$('up'),ups=$('ups'),box=$('box'),inp=$('inp'),q=[],busy=false,miss=0;
function allow(v){up.hidden=!v&&!ups.children.length;box.hidden=!v}allow(B.dataset.up==='1');
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
function add(l){for(var i=0;i<l.length;i++)(function(f){var li=el('li'),n=el('div','n'),b=el('b','',f.name),p=el('progress'),s=el('span','st',''),r=el('button','b',${js(T.retry)});b.dir='auto';p.max=1;p.value=0;r.type='button';r.hidden=true;n.append(b);li.append(n,s,r,p);ups.append(li);
var j={f:f,p:p,s:s,r:r};r.onclick=function(){r.hidden=true;p.hidden=false;p.value=0;s.textContent='';s.className='st';q.push(j);go()};q.push(j)})(l[i]);go()}
function bad(j,t){j.p.hidden=true;j.r.hidden=false;j.s.className='st e';j.s.textContent=t}
function go(){if(busy||!q.length)return;busy=true;var j=q.shift(),x=new XMLHttpRequest();x.open('POST','u?name='+encodeURIComponent(j.f.name));
x.upload.onprogress=function(e){if(e.lengthComputable&&e.total){j.p.value=e.loaded/e.total;j.s.textContent=Math.floor(e.loaded/e.total*100)+'%'}};
x.onloadend=function(){busy=false;if(x.status===200){j.p.hidden=true;j.s.textContent=${js(T.sent)}}else{bad(j,x.status===403?${js(T.refused)}:x.status===507?${js(T.full)}:${js(T.failed)});if(x.status===403)allow(false)}go()};x.send(j.f)}
inp.onchange=function(){add(inp.files);inp.value=''};
['dragenter','dragover','dragleave','drop'].forEach(function(k){document.addEventListener(k,function(e){e.preventDefault();box.classList.toggle('on',!box.hidden&&(k==='dragenter'||k==='dragover'));if(k==='drop'&&!box.hidden&&e.dataTransfer)add(e.dataTransfer.files)})});
function ask(){if(document.hidden)return;fetch('s',{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(s){miss=0;$('end').hidden=true;allow(s.up);if(s.n!==N&&!busy&&!ups.children.length)location.reload()}).catch(function(){if(++miss>1&&!busy)$('end').hidden=false})}
setInterval(ask,4000);document.addEventListener('visibilitychange',ask)})();`;

export function wifiPage(o: { lang: string; rtl: boolean; text: WifiPageText }): string {
  const T = o.text;
  return `<!doctype html><html lang="${esc(o.lang)}" dir="${o.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(T.title)}</title><style>${CSS}</style></head>`
    + `<body data-n="{{count}}" data-up="{{up}}"><p id="end" role="status" hidden>${esc(T.ended)}</p><header><div><h1>${esc(T.title)}</h1><p class="dim">${esc(T.files)} <bdi>{{count}}</bdi> · <bdi dir="ltr">{{total}}</bdi></p></div><!--many--><a class="b p" href="{{zip}}" download title="${esc(T.zip)}">${svg('get')}${esc(T.all)}</a><!--/many--></header>`
    + `<ul><!--row--><li><div class="n"><b dir="auto">{{name}}</b><small><bdi dir="ltr">{{size}}</bdi><!--dir--> · <bdi>{{dir}}</bdi><!--/dir--></small></div><div class="a"><!--play--><a class="b" href="{{view}}" target="_blank" rel="noopener">${svg('play')}${esc(T.play)}</a><!--/play--><!--open--><a class="b" href="{{view}}" target="_blank" rel="noopener">${svg('open')}${esc(T.open)}</a><!--/open--><a class="b" href="{{get}}" download>${svg('get')}${esc(T.get)}</a></div></li><!--/row--></ul>`
    + `<section id="up" hidden><h2>${esc(T.send)}</h2><div class="pick" id="box"><span class="b p">${svg('up')}${esc(T.pick)}</span><span class="dim drop">${esc(T.drop)}</span><input id="inp" type="file" multiple aria-label="${esc(T.pick)}"></div><ul id="ups" aria-live="polite"></ul></section>`
    + `<script>${script(T)}</script></body></html>`;
}
