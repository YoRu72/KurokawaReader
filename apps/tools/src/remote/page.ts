// The phone remote's page: one self-contained HTML file the computer serves (remote.rs) to the phone that scanned its
// code — no app on the phone, any browser. Made here, in the language the app is in, and handed to the shell when the
// remote starts. It asks the computer what plays about once a second (/api/state, with the key from its own address)
// and posts each command (/api/cmd); it never loads anything from elsewhere. The transport rows stay left to right in
// Arabic, as the player's own (only words follow their direction).

export interface PageText {
  title: string; idle: string; offline: string; badKey: string; play: string; pause: string; back10: string; fwd10: string; prev: string; next: string;
  mute: string; volume: string; subs: string; speed: string; stop: string; browse: string; up: string; down: string; left: string; right: string; ok: string; back: string;
  search: string; type: string; typeHint: string; enter: string; noBox: string; anime: string; tv: string; downloads: string; videos: string; seek: string;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICON: Record<string, string> = {
  play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  prev: '<polygon points="19 20 9 12 19 4 19 20" fill="currentColor" stroke="none"/><line x1="5" y1="19" x2="5" y2="5"/>',
  next: '<polygon points="5 4 15 12 5 20 5 4" fill="currentColor" stroke="none"/><line x1="19" y1="5" x2="19" y2="19"/>',
  back10: '<path d="M3 12a9 9 0 1 0 3-6.7"/><polyline points="3 3 3 9 9 9"/>',
  fwd10: '<path d="M21 12a9 9 0 1 1-3-6.7"/><polyline points="21 3 21 9 15 9"/>',
  vol: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>',
  mute: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/>',
  subs: '<rect x="2" y="5" width="20" height="14" rx="2"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="12" y1="12" x2="18" y2="12"/><line x1="6" y1="15.5" x2="14" y2="15.5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none"/>',
  up: '<polyline points="6 15 12 9 18 15"/>', down: '<polyline points="6 9 12 15 18 9"/>', left: '<polyline points="15 6 9 12 15 18"/>', right: '<polyline points="9 6 15 12 9 18"/>',
  back: '<polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/>', search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
};
const svg = (k: string): string => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k]}</svg>`;

export function remotePage(o: { lang: string; rtl: boolean; name: string; text: PageText; digits?: 'arab' | 'latn' }): string {
  const T = o.text; const b = (id: string, ic: string, label: string, cls = ''): string => `<button type="button" id="${id}" class="${cls}" aria-label="${esc(label)}" title="${esc(label)}">${svg(ic)}</button>`;
  const css = `*{box-sizing:border-box}html,body{margin:0;background:#141218;color:#e6e0e9;font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Arabic",sans-serif;-webkit-tap-highlight-color:transparent}
body{max-width:560px;margin:0 auto;padding:12px 14px 28px}header{display:flex;align-items:center;gap:10px;padding:6px 2px 14px}header b{font-size:15px;color:#cac4d0;font-weight:500;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dot{width:10px;height:10px;border-radius:50%;background:#6b6870;flex:none}.dot.on{background:#7fd99a}.card{background:#211f26;border-radius:22px;padding:18px 16px;margin-bottom:14px}
h1{font-size:20px;margin:0 0 2px;font-weight:600;overflow-wrap:anywhere}.detail{color:#cac4d0;font-size:14px;margin:0 0 12px;min-height:1.2em}.note{color:#cac4d0;font-size:14px;margin:6px 0 0}.note.err{color:#f2b8b5}
h2{font-size:14px;font-weight:600;color:#cac4d0;margin:0 0 10px;letter-spacing:.02em}.row{display:flex;align-items:center;gap:10px}.ltr{direction:ltr}
.times{display:flex;justify-content:space-between;font-size:13px;color:#cac4d0;font-variant-numeric:tabular-nums;margin-top:2px}
input[type=range]{width:100%;height:48px;accent-color:#d0bcff;margin:0;background:transparent}
button{min-width:48px;min-height:48px;border:0;border-radius:16px;background:#2b2930;color:#e6e0e9;display:inline-flex;align-items:center;justify-content:center;gap:6px;font:inherit;cursor:pointer;padding:0 12px}
button:active{background:#36343b}button:disabled{opacity:.4}button.big{width:76px;height:76px;border-radius:38px;background:#d0bcff;color:#381e72}button.on{background:#4f378b;color:#eaddff}
.transport{display:flex;justify-content:space-between;align-items:center;margin:8px 0 6px}.vol{display:flex;align-items:center;gap:8px;margin-top:8px}.vol input{flex:1}
select{min-height:48px;border-radius:16px;background:#2b2930;color:#e6e0e9;border:0;padding:0 12px;font:inherit}
.pad{display:grid;grid-template-columns:repeat(3,64px);grid-template-rows:repeat(3,64px);gap:8px;justify-content:center;margin:6px auto 12px}.pad button{width:64px;height:64px;border-radius:20px}.pad .okb{background:#4f378b;color:#eaddff;font-weight:600}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips button{border-radius:24px;padding:0 16px;font-size:15px}
.type{display:flex;gap:8px}.type input{flex:1;min-width:0;min-height:48px;border-radius:16px;border:1px solid #49454f;background:#1d1b20;color:#e6e0e9;padding:0 14px;font:inherit}
.idle .needs{opacity:.4;pointer-events:none}`;
  const js = `(function(){var K=(new URLSearchParams(location.search)).get('k')||'';var $=function(i){return document.getElementById(i)};var S=null,drag=false,vdrag=false,lastOk=0,dead=false;
var AR=${o.digits === 'arab' ? 'true' : 'false'};function dg(s){return AR?String(s).replace(/[0-9]/g,function(d){return '٠١٢٣٤٥٦٧٨٩'[d]}):String(s)}
function ft(s){s=Math.max(0,Math.round(s||0));var h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return dg((h?h+':'+(m<10?'0':''):'')+m+':'+(x<10?'0':'')+x)}
function note(t,err){var n=$('note');n.textContent=t||'';n.className='note'+(err?' err':'');n.hidden=!t}
function cmd(c){if(dead)return Promise.resolve();return fetch('/api/cmd?k='+encodeURIComponent(K),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(c)}).then(function(r){if(r.status===401){dead=true;note(${JSON.stringify(T.badKey)},true)}setTimeout(poll,150)}).catch(function(){note(${JSON.stringify(T.offline)},true)})}
function draw(s){S=s;document.body.classList.toggle('idle',!!s.idle);$('dot').className='dot'+(s.idle?'':' on');
$('t').textContent=s.idle?${JSON.stringify(T.idle)}:(s.title||'');$('d').textContent=s.idle?'':(s.detail||'');
if(!drag){$('seek').max=String(s.dur||0);$('seek').value=String(s.pos||0)}$('pos').textContent=ft(drag?+$('seek').value:s.pos);$('dur').textContent=ft(s.dur);
var pp=$('pp');pp.innerHTML=s.playing?${JSON.stringify(svg('pause'))}:${JSON.stringify(svg('play'))};pp.setAttribute('aria-label',s.playing?${JSON.stringify(T.pause)}:${JSON.stringify(T.play)});
if(!vdrag){$('vol').max=String(s.volMax||1);$('vol').value=String(s.muted?0:s.volume)}$('mute').classList.toggle('on',!!s.muted);$('mute').innerHTML=s.muted?${JSON.stringify(svg('mute'))}:${JSON.stringify(svg('vol'))};
$('subs').classList.toggle('on',!!s.subs);$('subs').setAttribute('aria-pressed',String(!!s.subs));var sp=$('speed');if(document.activeElement!==sp)sp.value=String(s.speed);
$('prev').hidden=$('next').hidden=!s.list;var tb=$('tx');if(s.text){tb.placeholder=s.text.placeholder||'';if(document.activeElement!==tb&&tb.value!==s.text.value)tb.value=s.text.value}$('typehint').textContent=s.text?${JSON.stringify(T.typeHint)}:${JSON.stringify(T.noBox)}}
function poll(){if(dead||document.hidden)return;fetch('/api/state?k='+encodeURIComponent(K),{cache:'no-store'}).then(function(r){if(r.status===401){dead=true;note(${JSON.stringify(T.badKey)},true);return null}return r.json()}).then(function(s){if(!s)return;lastOk=Date.now();note('');draw(s)}).catch(function(){if(Date.now()-lastOk>2500)note(${JSON.stringify(T.offline)},true)})}
setInterval(poll,1000);document.addEventListener('visibilitychange',poll);poll();
$('pp').onclick=function(){if(S)S.playing=!S.playing;cmd({action:'togglePlayback'})};$('b10').onclick=function(){cmd({action:'seekBy',deltaSec:-10})};$('f10').onclick=function(){cmd({action:'seekBy',deltaSec:10})};
$('prev').onclick=function(){cmd({action:'prevEpisode'})};$('next').onclick=function(){cmd({action:'nextEpisode'})};$('stop').onclick=function(){cmd({action:'stop'})};
var sk=$('seek');sk.oninput=function(){drag=true;$('pos').textContent=ft(+sk.value)};sk.onchange=function(){drag=false;cmd({action:'seek',positionSec:+sk.value})};
var vl=$('vol');vl.oninput=function(){vdrag=true;cmd({action:'setVolume',volume:+vl.value})};vl.onchange=function(){vdrag=false};
$('mute').onclick=function(){cmd({action:'setMuted',muted:!(S&&S.muted)})};$('subs').onclick=function(){cmd({action:'toggleSubtitles'})};$('speed').onchange=function(){cmd({action:'setSpeed',speed:+$('speed').value})};
['up','down','left','right'].forEach(function(k){$('n-'+k).onclick=function(){cmd({action:'nav',key:k})}});$('n-ok').onclick=function(){cmd({action:'nav',key:'select'})};$('n-back').onclick=function(){cmd({action:'nav',key:'back'})};
$('n-search').onclick=function(){cmd({action:'openSearch'})};Array.prototype.forEach.call(document.querySelectorAll('[data-view]'),function(x){x.onclick=function(){cmd({action:'openView',view:x.getAttribute('data-view')})}});
var tx=$('tx'),tt=0;tx.oninput=function(){clearTimeout(tt);tt=setTimeout(function(){cmd({action:'setText',value:tx.value.slice(0,500)})},180)};
function sub(){clearTimeout(tt);cmd({action:'submitText',value:tx.value.slice(0,500)})}$('send').onclick=sub;tx.onkeydown=function(e){if(e.key==='Enter'){e.preventDefault();sub()}};
})();`;
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => `<option value="${v}">${o.digits === 'arab' ? String(v).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace('.', '٫') : v}×</option>`).join('');
  return `<!doctype html><html lang="${esc(o.lang)}" dir="${o.rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><meta name="theme-color" content="#141218"><meta name="referrer" content="no-referrer"><title>${esc(T.title)}</title><style>${css}</style></head>
<body class="idle"><header><span id="dot" class="dot"></span><b>${esc(o.name)}</b></header>
<section class="card"><h1 id="t">${esc(T.idle)}</h1><p id="d" class="detail"></p>
<div class="needs"><input id="seek" type="range" min="0" max="0" step="1" value="0" class="ltr" aria-label="${esc(T.seek)}"><div class="times ltr"><span id="pos">0:00</span><span id="dur">0:00</span></div>
<div class="transport ltr">${b('prev', 'prev', T.prev)}${b('b10', 'back10', T.back10)}${b('pp', 'play', T.play, 'big')}${b('f10', 'fwd10', T.fwd10)}${b('next', 'next', T.next)}</div>
<div class="vol ltr">${b('mute', 'vol', T.mute)}<input id="vol" type="range" min="0" max="1" step="0.05" value="1" aria-label="${esc(T.volume)}">${b('subs', 'subs', T.subs)}</div>
<div class="row" style="margin-top:10px"><label class="row" style="flex:1;gap:8px"><span>${esc(T.speed)}</span><select id="speed" class="ltr" aria-label="${esc(T.speed)}">${speeds}</select></label>${b('stop', 'stop', T.stop)}</div></div>
<p id="note" class="note" hidden></p></section>
<section class="card"><h2>${esc(T.browse)}</h2><div class="pad ltr"><span></span>${b('n-up', 'up', T.up)}<span></span>${b('n-left', 'left', T.left)}<button type="button" id="n-ok" class="okb" aria-label="${esc(T.ok)}">${esc(T.ok)}</button>${b('n-right', 'right', T.right)}${b('n-back', 'back', T.back)}${b('n-down', 'down', T.down)}${b('n-search', 'search', T.search)}</div>
<div class="chips"><button type="button" data-view="anime">${esc(T.anime)}</button><button type="button" data-view="tv">${esc(T.tv)}</button><button type="button" data-view="videos">${esc(T.videos)}</button><button type="button" data-view="downloads">${esc(T.downloads)}</button></div></section>
<section class="card"><h2>${esc(T.type)}</h2><div class="type"><input id="tx" type="text" enterkeyhint="send" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="${esc(T.type)}"><button type="button" id="send">${esc(T.enter)}</button></div><p id="typehint" class="note">${esc(T.noBox)}</p></section>
<script>${js.replace(/<\//g, '<\\/')}</script></body></html>`;
}
