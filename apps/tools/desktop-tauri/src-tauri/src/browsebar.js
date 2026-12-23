(function(){if(window.top!==window)return;var S=__S__;var CMD=__CMD__;var C=__C__;
/* Every page of the browser's, before the site's own scripts: the bar and its panels, the box that asks where a page
   may go, new windows and jumps to another site held (browser.rs decides: popguard.rs), the title sent when it
   changes; how each page came (for Back: browsenav.rs); on a blank page the start page and, over any page, the lists
   (browsehome.js, set in at the end). What the site could replace is taken here first; the bar's token and what the shell tells the bar (the tabs, the
   bookmarks, the history) are touched by nothing of the site's: no method, getter or setter it could replace is given them, an element of the bar's or an event on one. */
var W=window,D=document,A=Reflect.apply,EP=Event.prototype,pd=EP.preventDefault,sip=EP.stopImmediatePropagation,ael=EventTarget.prototype.addEventListener,ce=D.createElement,cns=D.createElementNS,sa=Element.prototype.setAttribute,ga=Element.prototype.getAttribute,ap=Node.prototype.appendChild,rm=Node.prototype.removeChild,ash=Element.prototype.attachShadow,clo=Element.prototype.closest,gbr=Element.prototype.getBoundingClientRect,qs=Element.prototype.querySelector,gcs=W.getComputedStyle,sT=W.setTimeout,sI=W.setInterval,pn=performance.now,wo=W.open,URLc=W.URL,rnd=Math.random,nw=Date.now,mfl=Math.floor,mmin=Math.min,n2s=Number.prototype.toString,sub=String.prototype.slice,low=String.prototype.toLowerCase,rep=String.prototype.replace,idx=String.prototype.indexOf,ends=String.prototype.endsWith,ib=Node.prototype.insertBefore,foc=HTMLElement.prototype.focus,blu=HTMLElement.prototype.blur,sel=HTMLInputElement.prototype.select,spc=Element.prototype.setPointerCapture,hgo=History.prototype.go,hist=W.history,wst=W.stop,cT=W.clearTimeout,rAF=W.requestAnimationFrame;
function G(p,k){var d=Object.getOwnPropertyDescriptor(p,k);return function(o){return A(d.get,o,[]);};}function P(p,k){var d=Object.getOwnPropertyDescriptor(p,k);return function(o,v){A(d.set,o,[v]);};}
var setText=P(Node.prototype,'textContent'),first=G(Node.prototype,'firstChild'),parent=G(Node.prototype,'parentNode'),href=G(HTMLAnchorElement.prototype,'href'),trusted=function(e){return e.isTrusted===true;},setVal=P(HTMLInputElement.prototype,'value'),getVal=G(HTMLInputElement.prototype,'value'),uHost=G(URL.prototype,'hostname'),uHref=G(URL.prototype,'href'),nextS=G(Node.prototype,'nextSibling'),sTop=G(Element.prototype,'scrollTop'),setTop=P(Element.prototype,'scrollTop'),sH=G(Element.prototype,'scrollHeight'),cH=G(Element.prototype,'clientHeight'),target=G(EP,'target'),setHid=P(HTMLElement.prototype,'hidden'),setDis=P(HTMLButtonElement.prototype,'disabled'),isHid=G(HTMLElement.prototype,'hidden'),nName=G(Node.prototype,'nodeName'),eK=G(KeyboardEvent.prototype,'key'),eS=G(KeyboardEvent.prototype,'shiftKey'),eB=G(MouseEvent.prototype,'button'),eC=G(MouseEvent.prototype,'ctrlKey'),eM=G(MouseEvent.prototype,'metaKey'),eX=G(MouseEvent.prototype,'clientX'),eY=G(MouseEvent.prototype,'clientY'),eP=G(PointerEvent.prototype,'pointerType'),rex=RegExp.prototype.exec,upp=String.prototype.toUpperCase,trm=String.prototype.trim,cca=String.prototype.charCodeAt,has=Object.prototype.hasOwnProperty,isA=Array.isArray,enc=W.encodeURIComponent,jstr=JSON.stringify,DT=Date,yr=DT.prototype.getFullYear,mo=DT.prototype.getMonth,da=DT.prototype.getDate,sda=DT.prototype.setDate,DTF=Intl.DateTimeFormat,dfm=G(DTF.prototype,'format');
function is(r,s){return A(rex,r,[s])!==null;}
/* (What the shell tells, with nothing under it: a name not there is not looked for in the site's Object.prototype; a list is counted, not an Array.) */
function pure(o){if(!o||typeof o!=='object')return o;var n={__proto__:null};if(isA(o)){for(var i=0;i<o.length;i++)n[i]=pure(o[i]);n.length=o.length;}else for(var k in o)if(A(has,o,[k]))n[k]=pure(o[k]);return n;}
function put(l,x){l[l.length++]=x;}function list(){return {__proto__:null,length:0};}function at2(l,x){for(var i=0;i<l.length;i++)if(l[i]===x)return i;return -1;}
function on(o,t,f){A(ael,o,[t,f,true]);}function stop(e){A(pd,e,[]);}function now(){return A(pn,performance,[]);}
function w(k,en){return (C.words&&C.words[k])||en;}function fill(s,k,v){var h='{'+k+'}',i=A(idx,s,[h]);return i<0?s:A(sub,s,[0,i])+v+A(sub,s,[i+h.length]);}
function num(n){var s=''+n,d=C.words&&C.words.digits;if(!d||d.length!==10)return s;var o='';for(var i=0;i<s.length;i++)o+=s[i]>='0'&&s[i]<='9'?d[+s[i]]:s[i];return o;}
var L=C.look||{};
/* ---- to the shell */
function cmd(o,only){var m={__proto__:null,k:CMD};if(typeof o==='string')m.act=o;else for(var k in o)m[k]=o[k];S.send('c'+A(n2s,nw(),[36])+A(n2s,mfl(rnd()*1e6),[36]),m,null,only||'');}
/* (Going somewhere: at once, even while the site's own next page is on its way.) */
function off(o){S.free();cmd(o);}
function addr(v,e){v=A(trm,''+(v||''),[]);if(!v)return null;if(is(/^(https?|magnet):/i,v))return v;if(!is(/\s/,v)){var h=A(rex,/^[^\/?#]*/,[v])[0];if(is(/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])(:\d{1,5})?$/i,h))return 'http://'+v;var m=A(rex,/^(?:[\p{L}\p{N}-]+\.)+([\p{L}\p{N}-]{2,})(?::\d{1,5})?$/u,[h]);if(m&&is(/\p{L}/u,m[1]))return 'https://'+v;}return (e||'https://duckduckgo.com/?q=')+enc(v);}
var FX=/\.(m3u8|mpd|mp4|mkv|webm|m4v|mov|mp3|m4a|flac|ogg|opus|aac|wav|zip|7z|rar|apk|pdf|epub|torrent)(\?|#|$)/i;
function found(){var s={},n=0;function a(u){if(!u||/^(blob|data):/.test(u)||s[u])return;s[u]=1;n++;}
D.querySelectorAll('video,audio').forEach(function(v){if(v.getAttribute('src'))a(v.src);v.querySelectorAll('source[src]').forEach(function(x){a(x.src);});});
D.querySelectorAll('a[href]').forEach(function(x){if(FX.test(x.href))a(x.href);});
try{performance.getEntriesByType('resource').forEach(function(r){if(/\.(m3u8|mpd)(\?|$)/i.test(r.name)||r.initiatorType==='video'||r.initiatorType==='audio')a(r.name.split('#')[0]);});}catch(e){}return n;}

/* ---- what the page may do: the user's own tap on a link they can see goes through; the rest is asked about */
var tapT=-9999,link=null,pass=null,form=null,st={__proto__:null,rule:'ask',site:''};
function tapped(){return now()-tapT<1500;}
function parse(u){try{return new URLc(u,D.baseURI);}catch(e){return null;}}
/* (As near as the page needs it: the shell's own site_of has the last word on what is asked.) */
function same(h){var m=location.hostname;if(h===m)return true;var s=st.site;return !!s&&(h===s||A(ends,h,['.'+s]));}
function web(u){return is(/^https?:/i,u);}
function seen(a){try{var r=A(gbr,a,[]),o=1,n=a;for(;n&&n.nodeType===1;n=n.parentElement)o*=+A(gcs,W,[n]).opacity;var words=(a.innerText||'').trim(),pic=A(qs,a,['img,svg,picture,video,canvas'])||A(gcs,W,[a]).backgroundImage!=='none';return !(o<.15||(!words&&!pic)||(r.width*r.height>innerWidth*innerHeight*.5&&words.length<3));}catch(e){return false;}}
function away(t){t=A(low,String(t||''),[]);return !!t&&t!=='_self'&&t!=='_top'&&t!=='_parent';}
function ask(kind,to,own,wide){cmd({act:'nav',kind:kind,to:A(sub,to,[0,6000]),tap:tapped(),link:!!own,popup:!!wide});}
on(W,'pointerdown',function(e){if(trusted(e)){tapT=now();touch(e);}});on(W,'pointerup',function(e){if(trusted(e))tapT=now();});on(W,'keydown',function(e){if(trusted(e)){if(e.key==='Enter'||e.key===' ')tapT=now();touch(e);}});
/* ---- how a page came, for Back: one that goes on to another without a touch is no place to come back to */
/* (A message is a try to go somewhere, and that uses up the user's press: a button that opens a file chooser or fills the screen would do nothing the first time. So it is told at once only for a link that leads away, else once the press no longer counts; WebView2 itself says who started a page, browser.rs watch_taps.) */
var used=false,told=false,lateT=0,NV=W.navigation;function touch(e){var x=target(e),a=null,to='';if(x===host)return;used=true;if(told)return;A(cT,W,[lateT]);
try{a=x&&x.nodeType===1&&(e.type==='pointerdown'||e.key==='Enter')?A(clo,x,['a[href]']):null;to=a instanceof HTMLAnchorElement?href(a):'';}catch(q){}
if(web(to)&&bare(to)!==bare(location.href))tell();else lateT=A(sT,W,[tell,5200]);}
function tell(){if(!used||told)return;told=true;cmd({act:'touch'});}function bare(u){return A(rep,u,[/#.*$/,'']);}
/* (Said once the page is read: a try to go somewhere while it still comes would stop it in some web views.) */
var early=D.readyState==='loading'?[]:null;function came(how,by,stay){var m={act:'came',how:how,by:by||0,url:A(sub,location.href,[0,4000]),len:hist.length,tap:used,stay:!!stay};if(!stay){used=told=false;A(cT,W,[lateT]);}if(early)early[early.length]=m;else cmd(m);}
if(early)on(D,'DOMContentLoaded',function(){var l=early;early=null;for(var i=0;l&&i<l.length;i++)cmd(l[i]);});
function how(){var n='';try{n=NV&&NV.activation&&NV.activation.navigationType||'';}catch(e){}if(!n)try{n=performance.getEntriesByType('navigation')[0].type;}catch(e){}return n==='traverse'||n==='back_forward'?'moved':n==='reload'||n==='replace'?'same':n==='push'?'new':'load';}
came(how(),0);on(W,'pageshow',function(e){if(e.persisted)came('moved',0);});
if(NV)try{A(ael,NV,['currententrychange',function(e){var t=e.navigationType;if(!t||t==='reload')return;var by=0;if(t==='traverse')try{by=NV.currentEntry.index-e.from.index;}catch(q){}came(t==='push'?'new':t==='replace'?'same':'moved',by,t==='replace');},true]);}catch(e){}
function click(e){var x=target(e),a=null;try{a=x&&x.nodeType===1?A(clo,x,['a[href]']):null;}catch(q){}link=null;if(!a||!(a instanceof HTMLAnchorElement))return;var to=href(a);if(trusted(e)){tapT=now();link={u:to,t:now(),ok:seen(a)};}
if(A(ga,a,['download'])!==null||!/^[a-z][a-z0-9+.-]*:/i.test(to)||/^(javascript|blob|data|about):/i.test(to))return;
/* (Asked for by the user in so many ways: the middle button, Ctrl or Command with a click.) */
var own=trusted(e)&&(e.button===1||e.ctrlKey||e.metaKey);if(e.button===2||(!own&&!away(A(ga,a,['target']))))return;if(!web(to))return;
stop(e);if(own&&link.ok)cmd({act:'tab',url:to,behind:true});else if(tapped())ask('open',to,link&&link.ok,false);else cmd({act:'drop',kind:'open',to:to});}
on(D,'click',click);on(D,'auxclick',click);
on(D,'submit',function(e){var f=target(e);if(f&&away(A(ga,f,['target'])))A(sa,f,['target','_self']);form={f:f,b:e.submitter||null};});
try{W.open=function(u,name,feat){var to=u?parse(String(u)):null;if(!to){if(!tapped()){cmd({act:'drop',kind:'open',to:''});return null;}return st.rule==='allow'?A(wo,W,arguments):null;}
var s=uHref(to);if(!/^(https?|magnet):/i.test(s)){if(!/^(javascript|data|blob|about):/i.test(s))ask('app',s,false,false);return null;}
if(/^magnet:/i.test(s)){if(tapped())location.assign(s);return null;}
if(!tapped()){cmd({act:'drop',kind:'open',to:s});return null;}
/* (A window of its own size — a sign-in — of the same site or of one allowed: the web view's own, that can answer its opener.) */
var wide=/(^|[ ,])(width|height|popup)/i.test(String(feat||''));if(wide&&C.popups&&(st.rule==='allow'||same(uHost(to))))return A(wo,W,arguments);
ask('open',s,false,wide);return null;};}catch(e){}
var nv=W.navigation;if(nv)try{A(ael,nv,['navigate',function(e){var to=e.destination&&e.destination.url||'';if(A(idx,to,['https://kr-lane.invalid/'])===0){A(sip,e,[]);return;}
if(e.navigationType==='traverse'||e.navigationType==='reload'||e.hashChange||e.destination.sameDocument||e.downloadRequest!=null&&e.downloadRequest!==undefined||!e.cancelable)return;
if(pass&&(pass===to||pass==='*')){pass=null;return;}if(/^(about|javascript|data|blob|magnet|file):/i.test(to))return;
var u=parse(to);if(!u)return;if(web(to)&&same(uHost(u)))return;
stop(e);if(!e.formData)form=null;var own=link&&link.ok&&link.u===to&&now()-link.t<1500;ask(web(to)?'leave':'app',to,own||(!!e.formData&&form&&form.b&&tapped()),false);},true]);}catch(e){}
/* (Let through: a form is sent again as it was, anything else simply opened.) */
function go(u){if(form){var f=form.f,b=form.b;form=null;pass='*';var act=b&&A(ga,b,['formaction']);if(act)f.action=act;if(b&&b.name){var i=A(ce,D,['input']);i.type='hidden';i.name=b.name;i.value=b.value;A(ap,f,[i]);}A(HTMLFormElement.prototype.submit,f,[]);A(sT,W,[function(){pass=null;},3000]);return;}
pass=u;location.assign(u);A(sT,W,[function(){pass=null;},3000]);}

/* ---- drawing */
var IC={back:'M15 18l-6-6 6-6',forward:'M9 18l6-6-6-6',close:'M18 6L6 18M6 6l12 12',plus:'M12 5v14M5 12h14',reload:'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',menu:'M12 5h.01M12 12h.01M12 19h.01',up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',bookmark:'M6 4h12v16l-6-4-6 4z',globe:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',private:'M3 3l18 18M10.6 5.1A10 10 0 0 1 22 12a13 13 0 0 1-2.2 3.2M6.6 6.6A13 13 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',search:'M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0M21 21l-4.3-4.3',clock:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3 2',shield:'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z',copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2h9.3A2 2 0 0 1 16 4',external:'M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',grab:'M12 4v11M7 11l5 5 5-5M5 20h14',sites:'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',lock:'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',info:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 11v5M12 8h.01',folder:'M3 6h6l2 2h10v11H3z',edit:'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',into:'M18 18L7 7M7 15V7h8',paste:'M9 4h6v3H9zM9 5.5H6V21h12V5.5h-3',minus:'M5 12h14',size:'M4 19l5-13 5 13M5.8 14.5h6.4M15 19l3-8 3 8M16 16.5h4',low:'M4 5h16v14H4zM4 15h16',cookie:'M12 3a9 9 0 1 0 9 9a4 4 0 0 1-5-4a4 4 0 0 1-4-5M9 10h.01M8.5 15h.01M14 15h.01',share:'M12 15V4M8 7l4-4 4 4M6 11H5v10h14V11h-1',tabs:'M8 4h11a1 1 0 0 1 1 1v11M5 8h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z'};
var CSS=':host{all:initial}*{box-sizing:border-box}'
+'.k{--bg:#fef7ff;--fg:#1d1b20;--box:#f3edf7;--hi:#e6e0e9;--mu:#49454f;--ac:#6750a4;--on:#fff;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:8px;color:var(--fg);font:14px/1.45 system-ui,"Segoe UI",sans-serif;text-align:start;user-select:none}'
+'@media (prefers-color-scheme:dark){.k{--bg:#141218;--fg:#e6e0e9;--box:#211f26;--hi:#36343b;--mu:#cac4d0;--ac:#d0bcff;--on:#381e72}}'
+'.k.top{flex-direction:column}[hidden]{display:none!important}form,.p{background:var(--box);box-shadow:0 3px 14px rgba(0,0,0,.34)}form{display:flex;align-items:center;gap:2px;height:48px;padding:0 4px;border-radius:24px;user-select:none;margin:0;position:relative;transition:transform .17s}.gone>form{transform:translateY(80px)}.gone.top>form{transform:translateY(-80px)}'
+'.busy:after{content:"";position:absolute;bottom:0;inset-inline:22px;height:3px;border-radius:2px;background:linear-gradient(90deg,transparent,var(--ac),transparent) 0/40% 100% no-repeat;animation:go 1.1s linear infinite}@keyframes go{from{background-position:-70% 0}to{background-position:170% 0}}'
+'button{all:unset;box-sizing:border-box;min-width:40px;height:40px;padding:0 8px;border-radius:20px;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;color:inherit;font:inherit}'
+'button:hover{background:var(--hi)}button:focus-visible,.r:focus-visible{outline:2px solid var(--ac);outline-offset:1px}button:disabled{opacity:.38;cursor:default;background:none}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}.on svg{fill:var(--ac);stroke:var(--ac)}.m svg{stroke-width:3}.rtl .f svg{transform:scaleX(-1)}'
+'.n{border:2px solid currentColor;border-radius:6px;min-width:22px;height:22px;display:grid;place-items:center;font-weight:700;font-size:12px;padding:0 3px}'
+'input{all:unset;box-sizing:border-box;width:200px;height:40px;border-radius:20px;background:var(--bg);color:var(--fg);padding:0 14px;font:inherit;cursor:text;overflow:hidden;text-align:start;text-indent:0}input:focus{outline:2px solid var(--ac)}.fld{display:flex;align-items:center;direction:ltr;width:260px;height:40px;border-radius:20px;background:var(--bg);transition:width .15s;flex:none}.fld input{flex:1;width:0;background:none;padding:0 4px;direction:ltr;text-align:left}.fld input:focus{outline:none}.fld:focus-within{width:460px;outline:2px solid var(--ac)}.fld .warn svg{stroke:#b3261e}.fld .n{background:var(--ac);color:var(--on);border:0}.find>span{padding:0 6px;white-space:nowrap}'
+'.p{border-radius:20px;padding:10px;width:440px;max-width:calc(100vw - 24px);max-height:min(560px,calc(100vh - 90px));overflow:auto}.p h2{font-size:17px;margin:4px 8px 8px;font-weight:700}'
+'.r{display:flex;align-items:center;gap:12px;min-height:44px;padding:4px 8px;border-radius:12px;cursor:pointer}.r:hover{background:var(--hi)}.r>span{flex:1;min-width:0}.r b,.r small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;unicode-bidi:plaintext;text-align:left}.rtl .r b,.rtl .r small{text-align:right}.r small{color:var(--mu);font-size:12.5px}.r.cur,.r.into{background:var(--hi)}.r.cur b{font-weight:700}.r.held,.t.held{opacity:.35}.l{width:28px;height:28px;border-radius:9px;display:grid;place-items:center;flex:none;font-weight:700;font-size:14px;font-style:normal;color:#fff;background:#4a5fa8}.h1{background:#2f7a5b}.h2{background:#8a4a94}.h3{background:#2b7893}.h4{background:#a2464f}.h5{background:#5b6472}.h6{background:#6a53b5}.h7{background:#3f7d3a}.h8{background:#93486f}.ch{display:flex;flex-wrap:wrap;gap:6px;padding:2px 0 8px}.ch button{background:var(--hi)}.ch .pri{background:var(--ac);color:var(--on)}.hd{display:flex;align-items:center;gap:4px;min-height:44px}.hd h2{flex:1;margin:0 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.hd .go,.lk{color:var(--ac);font-weight:600}.p>input,.p>label input{width:100%;margin:0 0 8px}.p label{display:block;color:var(--mu);font-size:13px;margin:0 0 2px;text-indent:8px}'
/* the start page: the bar at its top, wide, what is suggested over the rest */
+'.k.home{position:fixed;inset:0;display:block;overflow:auto;background:var(--bg);padding:28px 24px 40px}.home>form{max-width:760px;margin:0 auto;z-index:3;position:sticky;top:0}.home .fld,.home .fld:focus-within{flex:1;width:0}.home>.p{position:fixed;top:88px;inset-inline:0;margin:0 auto;width:calc(100vw - 48px);max-width:760px;z-index:4;max-height:calc(100vh - 120px)}.home>.say{position:fixed;bottom:20px;inset-inline-start:24px;z-index:5}'
+'.st{max-width:760px;margin:18px auto 0}.st .hd{margin-top:14px}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:6px}.t{display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 6px;border-radius:16px;cursor:pointer;min-width:0;text-align:center;min-height:104px}.t:hover,.t.into{background:var(--box)}.t:focus-visible{outline:2px solid var(--ac)}.t .l{width:52px;height:52px;border-radius:17px;font-size:22px}.t .fo{background:var(--box);color:var(--ac)}.t span{max-width:100%;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere;font-size:13px;unicode-bidi:plaintext}.em{color:var(--mu);text-align:center;padding:64px 24px;max-width:460px;margin:0 auto}'
+'.w{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;margin-top:8px}.w button{background:var(--hi);font-weight:600;white-space:normal;text-align:center;line-height:1.2;height:auto;min-height:40px;padding:6px 10px}.w button:hover{filter:brightness(1.08)}.w .pri{background:var(--ac);color:var(--on)}'
+'.h{color:var(--mu);font-size:13px;margin:8px 8px 2px}.ask{width:460px;padding:16px}.ask .why{color:var(--mu)}.ask .s{font-size:22px;font-weight:700;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere;user-select:text;margin:2px 0}.rtl .ask .s,.rtl .ask .a{text-align:right}.ask .s i{font-style:normal;color:var(--mu)}.ask .a{direction:ltr;color:var(--mu);font-size:13px;overflow-wrap:anywhere;max-height:84px;overflow:auto;user-select:text}.ask .x{color:var(--ac);font-weight:600;margin-top:6px}'
+'.sw{width:40px;height:24px;border-radius:12px;background:var(--hi);border:2px solid var(--mu);position:relative}.r>.sw{flex:none}.sw:after{content:"";position:absolute;width:12px;height:12px;border-radius:50%;background:var(--mu);top:4px;inset-inline-start:4px;transition:.15s}.sw.y{background:var(--ac);border-color:var(--ac)}.sw.y:after{background:var(--on);inset-inline-start:19px}'
+'.say{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:22px;background:var(--fg);color:var(--bg)}.say button{color:var(--bg);font-weight:700;margin-inline-end:-10px}.say button:hover{background:rgba(127,127,127,.35)}@media (max-width:900px){.fld{width:160px}.fld:focus-within{width:280px}}@media (max-width:560px){.fld,.fld:focus-within{width:110px}}@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}';
function el(t,c,x){var e=A(ce,D,[t]);if(c)A(sa,e,['class',c]);if(x!==undefined&&x!==null)setText(e,x);return e;}
function add(p){for(var i=1;i<arguments.length;i++)if(arguments[i])A(ap,p,[arguments[i]]);return p;}
function icon(n){var NS='http://www.w3.org/2000/svg',s=A(cns,D,[NS,'svg']),p=A(cns,D,[NS,'path']);A(sa,s,['viewBox','0 0 24 24']);A(sa,p,['d',IC[n]||'']);return add(s,p);}
function empty(e){var c;while((c=first(e)))A(rm,e,[c]);return e;}
function btn(n,t,fn,c){var b=el('button',c);A(sa,b,['type','button']);A(sa,b,['title',t]);A(sa,b,['aria-label',t]);if(n)add(b,icon(n));on(b,'click',function(e){if(trusted(e))fn(e);});return b;}
function word(t,fn,c){var b=el('button',c,t);A(sa,b,['type','button']);on(b,'click',function(e){if(trusted(e))fn(e);});return b;}
/* (`n`: an icon's name, or what to put in its place.) */
function row(n,t,d,fn,end){var r=el('div','r');A(sa,r,['role','button']);A(sa,r,['tabindex','0']);if(n)add(r,typeof n==='string'?icon(n):n);var s=el('span');add(s,el('b','',t),d?el('small','',d):null);add(r,s,end);on(r,'click',function(e){if(trusted(e)&&!(end&&inEnd(e,end))&&!moved())fn(e);});on(r,'keydown',function(e){if(trusted(e)&&target(e)===r&&(eK(e)==='Enter'||eK(e)===' ')){stop(e);fn(e);}});return r;}
function inEnd(e,end){var n=target(e);while(n){if(n===end)return nName(n)==='BUTTON';n=parent(n);}return false;}
var box=el('div',C.rtl||L.rtl?'k rtl':'k');A(sa,box,['dir',C.rtl||L.rtl?'rtl':'ltr']);
/* (In the sheet, not on the element: a site that allows no inline style would undo it.) */
if(L.bg)CSS+='.k{--bg:'+L.bg+';--fg:'+L.fg+';--box:'+L.box+';--hi:'+L.high+';--mu:'+L.muted+';--ac:'+L.accent+';--on:'+L.onAccent+'}@media (prefers-color-scheme:dark){.k{--bg:'+L.bg+';--fg:'+L.fg+';--box:'+L.box+';--hi:'+L.high+';--mu:'+L.muted+';--ac:'+L.accent+';--on:'+L.onAccent+'}}';
var f=el('form'),panel=el('div','p'),askB=el('div','p ask'),findF=el('form','find'),note=el('div','say');setHid(panel,true);setHid(askB,true);setHid(findF,true);setHid(note,true);A(sa,askB,['role','alertdialog']);
function back(){off({act:'back'});}function ahead(){off({act:'forward'});}
var bk=btn('back',w('back','Back'),back,'f'),fw=btn('forward',w('forward','Forward'),ahead,'f'),rl=btn('reload',w('reload','Reload'),function(){if(busy)halt();else{load(true);location.reload();}});
/* (Held, or the other mouse button: the pages there, to jump to.) */
function hold(b,k){var t=0,done=false;on(b,'pointerdown',function(e){done=false;if(trusted(e)&&eB(e)===0)t=A(sT,W,[function(){done=true;cmd({act:'steps',back:k});},450]);});['pointerup','pointerleave','pointercancel'].forEach(function(x){on(b,x,function(){A(cT,W,[t]);});});on(b,'contextmenu',function(e){stop(e);if(trusted(e))cmd({act:'steps',back:k});});on(b,'click',function(e){if(done){stop(e);A(sip,e,[]);done=false;}});}
var fld=el('span','fld'),si=btn('lock',w('siteSheet','About this site'),function(){if(home)focus();else show('site');}),a=el('input'),cl=btn('close',w('clear','Clear'),function(){setVal(a,'');focus();typed();});setHid(cl,true);
a.spellcheck=false;A(sa,a,['autocomplete','off']);A(sa,a,['placeholder',w('address','Address or search')]);A(sa,a,['aria-label',w('address','Address or search')]);add(fld,si,a,cl);
function focus(){A(foc,a,[]);A(sel,a,[]);}
var tb=btn('',w('tabs','Tabs'),function(){show('tabs');}),tn=el('span','n','1');add(tb,tn);var gb=btn('grab',w('grab','Grab links'),function(){cmd('grab');}),gc=el('span','',''),mn=btn('menu',w('menu','Menu'),function(){show('menu');},'m');add(gb,gc);
hold(bk,true);hold(fw,false);add(f,bk,fw,rl,fld,gb,tb,mn);
/* ---- a page on its way: a line under the bar, «Stop» in the place of «Reload» */
var busy=false,busyT=0,coming=false;function load(o){busy=o;coming=false;A(sa,f,['class',o?'busy':'']);empty(rl);add(rl,icon(o?'close':'reload'));var t=o?w('stop','Stop'):w('reload','Reload');A(sa,rl,['title',t]);A(sa,rl,['aria-label',t]);A(cT,W,[busyT]);if(o)busyT=A(sT,W,[function(){if(D.readyState==='complete')load(false);},9000]);}
function halt(){try{A(wst,W,[]);}catch(e){}S.free();load(false);cmd('halt');}
on(W,'beforeunload',function(){load(true);});on(W,'load',function(){load(false);});
/* (The bar's own messages leave as navigations: one sent while the page still loads can cost it its load event.) */
on(D,'readystatechange',function(){if(D.readyState==='complete')load(false);});on(W,'pageshow',function(){if(D.readyState==='complete')load(false);});
/* ---- typed in the address field: what fits it (browser.rs finds it), the search last */
var home=null,found2=[],foundQ=null,pick=-1,own='';
function q(){return A(trm,getVal(a),[]);}
function fresh(){var v=q();return !v||(!home&&v===location.href);}
function typed(){setHid(cl,!getVal(a));pick=-1;cmd({act:'suggest',q:fresh()?'':q()},'q');if(what!=='find'){what='find';finder(false);setHid(panel,false);}draw();}
function leaveField(){if(what==='find')shut();setHid(cl,true);if(!home)setVal(a,/^about:/.test(location.href)?'':location.href);A(blu,a,[]);}
function openTyped(){var it=pick>=0?picks[pick]:null;if(it){it();return;}var to=addr(getVal(a),st.engine);if(to){shut();A(blu,a,[]);load(!/^magnet:/i.test(to));off({act:'go',url:to});}}
var picks=list();
on(a,'focus',function(){var was=getVal(a);A(sT,W,[function(){if(getVal(a)===was)A(sel,a,[]);},0]);if(!home)typed();});on(a,'click',function(){if(home&&!what)typed();});on(a,'input',typed);
on(a,'keydown',function(e){var k=eK(e);if(k!=='ArrowDown'&&k!=='ArrowUp'||!picks.length)return;stop(e);pick+=k==='ArrowDown'?1:-1;if(pick>=picks.length)pick=-1;if(pick<-1)pick=picks.length-1;draw();});
on(f,'submit',function(e){stop(e);A(sip,e,[]);if(trusted(e))openTyped();});
/* (Find in page: every match lit where the page can light them, the one in hand scrolled to.) */
var fi=el('input'),fc=el('span','',''),hits=[],at=0,sheet=null;A(sa,fi,['placeholder',w('find','Find in page')]);A(sa,fi,['aria-label',w('find','Find in page')]);
function light(){var hl=W.CSS&&CSS_H();if(!hl)return;hl.delete('kt-find');hl.delete('kt-at');if(!hits.length)return;var all=new Highlight();for(var i=0;i<hits.length;i++)all.add(hits[i]);hl.set('kt-find',all);var one=new Highlight(hits[at]);one.priority=1;hl.set('kt-at',one);}
function CSS_H(){return window.CSS.highlights&&window.Highlight?window.CSS.highlights:null;}
function find(q){hits=[];at=0;q=A(low,q,[]);if(q&&D.body){if(!sheet&&CSS_H())try{sheet=new CSSStyleSheet();sheet.replaceSync('::highlight(kt-find){background-color:#a8d5ff;color:#001d33}::highlight(kt-at){background-color:#0b57d0;color:#fff}');D.adoptedStyleSheets=D.adoptedStyleSheets.concat(sheet);}catch(e){}
var t=D.createTreeWalker(D.body,4),n;while((n=t.nextNode())&&hits.length<2000){var s=n.data.toLowerCase(),i=s.indexOf(q);if(i<0||s.length!==n.data.length)continue;var pe=n.parentElement;if(!pe||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(pe.nodeName)||(pe.checkVisibility&&!pe.checkVisibility()))continue;for(;i>=0&&hits.length<2000;i=s.indexOf(q,i+q.length)){var r=D.createRange();r.setStart(n,i);r.setEnd(n,i+q.length);hits.push(r);}}}step(0);}
function step(d){if(hits.length){at=(at+d+hits.length)%hits.length;var r=hits[at].getBoundingClientRect();if(r.top<60||r.bottom>innerHeight-90)scrollBy({top:r.top-innerHeight/2});}light();setText(fc,!getVal(fi)?'':hits.length?num(at+1)+' / '+num(hits.length):w('findNone','Nothing found'));}
function finder(o){setHid(findF,!o);if(o){setHid(panel,true);A(sT,W,[function(){A(foc,fi,[]);A(sel,fi,[]);},0]);if(getVal(fi))find(getVal(fi));}else{hits=[];light();}}
add(findF,fi,fc,btn('up',w('prev','Previous'),function(){step(-1);}),btn('down',w('next','Next'),function(){step(1);}),btn('close',w('closeFind','Close'),function(){finder(false);}));on(fi,'input',function(){find(getVal(fi));});on(findF,'submit',function(e){stop(e);A(sip,e,[]);step(1);});on(fi,'keydown',function(e){if(eK(e)==='Enter'&&eS(e)){stop(e);step(-1);}});
/* ---- the panels: tabs, bookmarks, history, the menu */
var what='',arg='';function shut(){var had=what;what='';setHid(panel,true);if(had==='find'){foundQ=null;found2=[];}}
function show(k,x){if(what===k&&!arg&&x===undefined){shut();return;}if(slid)slide(false);what=k;arg=x||'';finder(false);find3='';lists=200;lst=null;if(k==='bookmarks'||k==='history')cmd({act:'lists',n:lists});if(k==='site')cmd('site');draw();setHid(panel,false);setTop(panel,0);}
function open(u){shut();load(true);off({act:'go',url:u});}
/* (A page opened by a click, or beside this one by the middle button or Ctrl.) */
function page(r,u){on(r,'auxclick',function(e){if(trusted(e)&&eB(e)===1){stop(e);cmd({act:'tab',url:u,behind:true,own:true});}});on(r,'click',function(e){if(trusted(e)&&(eC(e)||eM(e))){stop(e);A(sip,e,[]);cmd({act:'tab',url:u,behind:true,own:true});}});return r;}
function letter(x){var n=x.name||x.url||'',c='',i=0;for(;i<n.length&&!c;i++)if(is(/[\p{L}\p{N}]/u,n[i]))c=A(upp,n[i],[]);var h=0,m=x.url?A(rex,/^(?:https?:\/\/)?(?:www\.)?([^\/]*)/i,[x.url]):null,s=m?m[1]:n;for(i=0;i<s.length;i++)h=(h*31+A(cca,s,[i]))%360;return el('i','l h'+h%9,c||'•');}
function head(t,back,acts){var h=el('div','hd');if(back)add(h,btn('back',w('back','Back'),back,'f'));add(h,el('h2','',t));for(var i=0;acts&&i<acts.length;i++)add(h,acts[i]);return h;}
function toggle(n,t,v,fn){return row(n,t,'',fn,el('span',v?'sw y':'sw'));}
function draw(){if(!what)return;if(what==='bookmarks'||what==='history'){drawLists();return;}lst=null;var top=sTop(panel);empty(panel);var i,l;
if(what==='find'){drawFound();return;}
if(what==='tabs'){drawTabs();setTop(panel,top);return;}
if(what==='closed'){drawClosed();return;}if(what==='edit'){drawEdit();return;}if(what==='folder'){drawFolder();return;}if(what==='entry'){drawEntry();return;}
if(what==='steps'){l=st.steps||[];add(panel,head(arg?w('back','Back'):w('forward','Forward')));for(i=0;i<l.length;i++)(function(x){add(panel,row(x.start?'tabs':letter(x),x.start?w('startPage','Start page'):x.name,x.under,function(){shut();off({act:'step',by:x.by});}));})(l[i]);return;}
if(what==='blocked'){add(panel,head(fill(w('blockedN','Blocked on this page: {n}'),'n',num(st.dropped||0)),function(){show('site');}));l=st.drops||[];for(i=l.length-1;i>=0;i--)(function(x){var u=x[1],p=u?parse(u):null;add(panel,row('shield',p&&uHost(p)||u||w('askOpen','This page wants to open a new window'),u,function(){if(web(u)){shut();cmd({act:'tab',url:u});}}));})(l[i]);return;}
if(what==='site'){drawSite();return;}
if(!home){add(panel,row('bookmark',st.marked?w('unbookmark','Remove the bookmark'):w('bookmark','Add a bookmark'),'',function(){shut();cmd({act:'mark',on:!st.marked});}));if(st.marked){A(sa,first(panel),['class','r on']);}}
add(panel,row('plus',w('newTab','New tab'),'',function(){shut();cmd({act:'new'});}),row('private',w('newPrivate','New private tab'),'',function(){shut();cmd({act:'new',private:true});}),row('bookmark',w('bookmarks','Bookmarks'),'',function(){show('bookmarks');}),row('clock',w('history','History'),'',function(){show('history');}));
if(!home){var z=el('span','hd'),pc=(st.prefs&&st.prefs.zoom)||100;add(z,btn('minus',w('smaller','Smaller'),function(){size(-10);}),word(num(pc)+'%',function(){size(0);}),btn('plus',w('larger','Larger'),function(){size(10);}));A(sa,z,['dir','ltr']);var zr=row('size',w('textSize','Text size'),'',function(){},z);add(panel,row('search',w('find','Find in page'),'',function(){finder(true);shut();}),zr);}
add(panel,toggle('shield',w('adblockPc','Block known ad sites'),st.adblock,function(){cmd({act:'adblock',on:!st.adblock});}),toggle('low',w('barLow','Address bar at the bottom'),low3(),function(){cmd({act:'pref',key:'bottom',value:!low3()});}));
if(!home)add(panel,row('copy',w('copyLink','Copy link'),'',function(){shut();cmd('copy');say(w('copied','Copied'));}),row('external',w('external','Open in the system’s browser'),'',function(){shut();cmd('external');}));
add(panel,row('sites',w('settings','Browser settings'),'',function(){shut();cmd('sites');}));}
function size(d){var z=(st.prefs&&st.prefs.zoom)||100;cmd({act:'pref',key:'zoom',value:d?Math.max(50,Math.min(200,z+d)):100});}
function low3(){return !(st.prefs&&st.prefs.bottom===false);}
var sayT=0,snackId='';function say(t,act,go){empty(note);add(note,el('span','',t));if(act)add(note,word(act,function(){setHid(note,true);go();}));setHid(note,false);A(cT,W,[sayT]);sayT=A(sT,W,[function(){setHid(note,true);},act?6000:2600]);}
/* ---- away going down the page, back at once going up, or when the mouse comes near */
var slid=false,lastY=0,ran=0;function slide(o){if(o===slid)return;slid=o;ran=0;dress();}
function dress(){A(sa,box,['class','k'+(C.rtl||L.rtl?' rtl':'')+(home?' home':'')+(low3()?'':' top')+(slid&&!home?' gone':'')]);var s=host.style;if(home){s.inset='0';}else{s.inset='auto';s[low3()?'bottom':'top']='12px';s[C.rtl||L.rtl?'right':'left']='12px';}var z=(st.prefs&&st.prefs.zoom)||100;s.zoom=home||z===100?'':String(100/z);}
on(W,'scroll',function(e){var x=target(e),se=D.scrollingElement;if(x===D||x===W)x=se;if(!x||x===host||x.nodeType!==1||(x!==se&&cH(x)<innerHeight*.6))return;var y=sTop(x),d=y-lastY;lastY=y;if(home||Math.abs(d)>innerHeight*2)return;
if(d<0){ran=Math.min(0,ran)+d;if(ran<-8||y<56)slide(false);}else if(d>0){ran=Math.max(0,ran)+d;if(ran>56&&y>120&&!what&&isHid(findF)&&isHid(askB)&&isHid(note)&&!inBar()&&y+cH(x)<sH(x)-8)slide(true);}});
function inBar(){return D.activeElement===host;}
on(D,'pointermove',function(e){if(slid&&trusted(e)&&(low3()?innerHeight-e.clientY:e.clientY)<64)slide(false);});on(box,'focusin',function(){slide(false);});
/* ---- the box: where the page wants to go, the site large, the whole address under it */
/* (The same box with one more counted: its buttons stay, so a page that keeps trying cannot take them from under the pointer; and a second click meant for the page, landing on a box only just shown, chooses nothing.) */
var askQ=null,askX=null,askT=0;function more(n){setHid(askX,!n);setText(askX,fill(w('alsoBlocked','Also blocked: {n}'),'n',num(n||0)));}
function drawAsk(q){if(q&&askQ&&q.to===askQ.to&&q.kind===askQ.kind&&q.page===askQ.page){more(q.more);return;}askQ=q;empty(askB);if(!q){setHid(askB,true);return;}askT=now();var app=q.kind==='app',h=q.host||'',s=q.site||'',i=h.length-s.length;
add(askB,el('div','why',app?w('askApp','This page wants to open another app'):q.kind==='open'?w('askOpen','This page wants to open a new window'):w('askLeave','This page wants to take you to another site')));
var big=el('div','s');if(app||!h)setText(big,app?q.app:q.to);else{if(i>0)add(big,el('i','',A(sub,h,[0,i])));add(big,el('span','',A(sub,h,[i>0?i:0])));}add(askB,big,el('div','a',q.to));askX=el('div','x');add(askB,askX);more(q.more);
if(slid)slide(false);function ans(h){return function(){if(h&&now()-askT<450)return;drawAsk(null);cmd({act:'answer',how:h});};}
var r1=el('div','w'),r2=el('div','w');if(!app||q.back)add(r1,word(w('openHere','Open here'),ans('here')));add(r1,app?word(w('openApp','Open the app'),ans('app')):word(w('openTab','Open in a new tab'),ans('tab')));add(r2,word(w('copy','Copy'),function(){cmd({act:'copy',url:q.to});say(w('copied','Copied'));}),word(w('dontOpen','Don’t open'),ans('')  ,'pri'));add(askB,r1,r2);
var b=app?q.page:s;if(b)add(askB,row('shield',fill(w('blockSite','Block {site}'),'site','\u2068'+b+'\u2069'),'',ans('block')));if(!app&&q.page)add(askB,row('sites',fill(w('allowSite','Always allow on {site}'),'site','\u2068'+q.page+'\u2069'),'',ans('allow')));setHid(askB,false);}
/* ---- the shell's word */
S.bar=function(t,o){if(t!==CMD)return;o=pure(o);S.free();if(o.op==='ask')drawAsk(o.ask);else if(o.op==='go')go(o.url);else if(o.op==='popup')A(wo,W,[o.url,'_blank','popup,width=520,height=680']);else if(o.op==='say')say(w(o.word,o.en));else if(o.op==='step'){if(o.by){load(true);A(hgo,hist,[o.by]);}else halt();}else if(o.op==='found'){if(o.q===(fresh()?'':q())){found2=o.list;foundQ=o.q;if(what==='find')draw();}}else if(o.op==='steps'){st.steps=o.list;if(o.list.length)show('steps',o.back?'back':'');}
else if(o.op==='paste'){var to=addr(o.text,st.engine);if(to){shut();A(blu,a,[]);load(true);cmd({act:'go',url:to});}else say(w('nothingToPaste','The clipboard holds no link'));}else if(o.op==='state'){for(var k in o)st[k]=o[k];if('home' in o)setHome(o.home);paint();if(what&&!is(/^(edit|folder|entry|steps|find)$/,what)&&!dragging())draw();
if(o.snack&&o.snack.id!==snackId){snackId=o.snack.id;var n=o.snack;say(n.n===undefined?w(n.word,n.en):fill(w(n.word,n.en),'n',num(n.n)),w(n.act,n.actEn),function(){cmd(n.do);});}}};
function paint(){var kin=0,l=st.tabs||[];for(var i=0;i<l.length;i++)if(l[i].private===st.private)kin++;setText(tn,num(kin||1));var tt=fill(w('tabsN','Open tabs: {n}'),'n',num(kin||1));A(sa,tb,['title',tt]);A(sa,tb,['aria-label',tt]);setDis(bk,!st.back);setDis(fw,!st.fwd);setDis(gb,!!home);setHid(rl,!!home);
var plain=!home&&/^http:/i.test(location.href);empty(si);add(si,icon(home?'search':st.private?'private':plain?'info':'lock'),st.dropped&&!home?el('span','n',num(st.dropped)):null);A(sa,si,['class',plain&&!st.private?'warn':'']);dress();if(!isHid(note)&&slid)slide(false);}
var gn=-1;function upd(){if(D.activeElement!==host)setVal(a,/^about:/.test(location.href)?'':location.href);
var n=0;if(!home)try{n=found();}catch(e){}if(n!==gn){gn=n;setText(gc,n?num(n):'');var g=n?fill(w('grabHint','Grab links; media seen on this page: {n}'),'n',num(n)):w('grab','Grab links');A(sa,gb,['title',g]);A(sa,gb,['aria-label',g]);}}
var host=A(ce,D,['kt-browser-bar']);host.id='kt-browser-bar';host.style.cssText='all:initial;position:fixed;z-index:2147483647;';
var root=A(ash,host,[{mode:'closed'}]);try{var cs=new CSSStyleSheet();cs.replaceSync(CSS);root.adoptedStyleSheets=[cs];}catch(e){add(root,el('style','',CSS));}
add(box,f,findF,panel,askB,note);add(root,box);dress();
/* (The site's own shortcuts do not fire while something is typed here.) */
['keydown','keyup','keypress','input'].forEach(function(t){A(ael,box,[t,function(e){A(sip,e,[]);},false]);});
__HOME__
function bar(){var r=D.documentElement;if(!r)return;if(!host.isConnected){A(ap,r,[host]);upd();}}
(function early(){if(D.documentElement)bar();else A(sT,W,[early,50]);})();if(D.readyState==='loading')on(D,'DOMContentLoaded',bar);/* (The start page is nothing that loads; a page whose own «loaded» went by unheard is asked.) */
if(D.readyState!=='complete'&&!/^about:/.test(location.href)){load(true);coming=true;}A(sI,W,[function(){bar();upd();if(coming&&D.readyState==='complete')load(false);},1000]);
on(D,'pointerdown',function(e){if(trusted(e)&&target(e)!==host&&what)shut();});on(box,'pointerdown',function(e){if(home&&what&&trusted(e)&&!within(e,panel)&&!within(e,f))shut();});
function within(e,b){var n=target(e);while(n){if(n===b)return true;n=parent(n);}return false;}
/* (The mouse's own back and forward buttons: the same Back as the bar's.) */
on(D,'mousedown',function(e){if(trusted(e)&&(e.button===3||e.button===4))stop(e);});on(D,'mouseup',function(e){if(trusted(e)&&(e.button===3||e.button===4)){stop(e);if(e.button===3)back();else ahead();}});
on(D,'keydown',function(e){if(!trusted(e))return;var k=A(low,String(e.key||''),[]),c=(e.ctrlKey||e.metaKey)&&!e.altKey,d=/^Digit([0-9])$/.exec(e.code||'');
if(k==='escape'){if(inBar()&&what==='find'){leaveField();return;}if(what)shut();else if(!isHid(findF))finder(false);else if(!isHid(askB)){drawAsk(null);cmd({act:'answer',how:''});}else if(busy)halt();else if(inBar())leaveField();return;}
if(e.altKey&&!e.ctrlKey&&!e.metaKey){if(e.key==='ArrowLeft'){stop(e);back();}else if(e.key==='ArrowRight'){stop(e);ahead();}return;}
if(!c){if(e.key==='F5'&&!e.altKey){stop(e);load(true);location.reload();}return;}
if(k==='tab'){stop(e);cmd({act:'next',d:e.shiftKey?-1:1});return;}
if(e.shiftKey){if(k==='n'||k==='p'){stop(e);cmd({act:'new',private:true});}else if(k==='t'){stop(e);cmd({act:'reopen'});}return;}
if(d&&d[1]!=='0'){stop(e);cmd({act:'nth',n:+d[1]});return;}
if(k==='g'){stop(e);cmd('grab');}else if(k==='l'){stop(e);slide(false);focus();}else if(k==='f'){stop(e);slide(false);finder(true);}else if(k==='r'){stop(e);load(true);location.reload();}else if(k==='t'){stop(e);cmd({act:'new'});}else if(k==='w'){stop(e);cmd({act:'close',id:''});}else if(k==='d'){stop(e);if(!home)cmd({act:'mark',on:!st.marked});}else if(k==='h'){stop(e);show('history');}
else if(k==='='||k==='+'){stop(e);size(10);}else if(k==='-'){stop(e);size(-10);}else if(k==='0'){stop(e);size(0);}});
var lastT='',lastU='';function title(){var t=D.title||location.href;if(t===lastT&&location.href===lastU)return;lastT=t;lastU=location.href;S.send('t'+A(n2s,nw(),[36])+A(n2s,mfl(rnd()*1e6),[36]),{title:A(sub,t,[0,200]),ua:navigator.userAgent},null,'t');}
A(sI,W,[title,1000]);if(D.readyState!=='loading')title();else on(D,'DOMContentLoaded',title);})();
