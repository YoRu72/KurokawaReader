(function(){if(window.top!==window)return;var S=__S__;var CMD=__CMD__;var C=__C__;
/* Every page of the browser's, before the site's own scripts: the bar and its panels, the box that asks where a page
   may go, new windows and jumps to another site held (browser.rs decides: popguard.rs), the title sent when it
   changes. What the site could replace is taken here first; the bar's token and what the shell tells the bar (its
   history, its choices) are touched by nothing of the site's. */
var W=window,D=document,A=Reflect.apply,EP=Event.prototype,pd=EP.preventDefault,sip=EP.stopImmediatePropagation,ael=EventTarget.prototype.addEventListener,ce=D.createElement,cns=D.createElementNS,sa=Element.prototype.setAttribute,ga=Element.prototype.getAttribute,ap=Node.prototype.appendChild,rm=Node.prototype.removeChild,ash=Element.prototype.attachShadow,clo=Element.prototype.closest,gbr=Element.prototype.getBoundingClientRect,qs=Element.prototype.querySelector,gcs=W.getComputedStyle,sT=W.setTimeout,sI=W.setInterval,pn=performance.now,wo=W.open,URLc=W.URL,rnd=Math.random,nw=Date.now,mfl=Math.floor,mmin=Math.min,n2s=Number.prototype.toString,sub=String.prototype.slice,low=String.prototype.toLowerCase,rep=String.prototype.replace,idx=String.prototype.indexOf,ends=String.prototype.endsWith;
function G(p,k){var d=Object.getOwnPropertyDescriptor(p,k);return function(o){return A(d.get,o,[]);};}function P(p,k){var d=Object.getOwnPropertyDescriptor(p,k);return function(o,v){A(d.set,o,[v]);};}
var setText=P(Node.prototype,'textContent'),first=G(Node.prototype,'firstChild'),parent=G(Node.prototype,'parentNode'),href=G(HTMLAnchorElement.prototype,'href'),trusted=function(e){return e.isTrusted===true;},setVal=P(HTMLInputElement.prototype,'value'),getVal=G(HTMLInputElement.prototype,'value'),uHost=G(URL.prototype,'hostname'),uHref=G(URL.prototype,'href'),target=G(EP,'target'),setHid=P(HTMLElement.prototype,'hidden'),setDis=P(HTMLButtonElement.prototype,'disabled');
function on(o,t,f){A(ael,o,[t,f,true]);}function stop(e){A(pd,e,[]);}function now(){return A(pn,performance,[]);}
function w(k,en){return (C.words&&C.words[k])||en;}function fill(s,k,v){var h='{'+k+'}',i=A(idx,s,[h]);return i<0?s:A(sub,s,[0,i])+v+A(sub,s,[i+h.length]);}
function num(n){var s=''+n,d=C.words&&C.words.digits;if(!d||d.length!==10)return s;var o='';for(var i=0;i<s.length;i++)o+=s[i]>='0'&&s[i]<='9'?d[+s[i]]:s[i];return o;}
var L=C.look||{};
/* ---- to the shell */
function cmd(o){var m={__proto__:null,k:CMD};if(typeof o==='string')m.act=o;else for(var k in o)m[k]=o[k];S.send('c'+A(n2s,nw(),[36])+A(n2s,mfl(rnd()*1e6),[36]),m,null,'');}
function addr(v){v=String(v||'').trim();if(!v)return null;if(/^(https?|magnet):/i.test(v))return v;if(!/\s/.test(v)){var h=v.split(/[\/?#]/)[0];if(/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:.]+\])(:\d{1,5})?$/i.test(h))return 'http://'+v;var m=/^(?:[\p{L}\p{N}-]+\.)+([\p{L}\p{N}-]{2,})(?::\d{1,5})?$/u.exec(h);if(m&&/\p{L}/u.test(m[1]))return 'https://'+v;}return 'https://duckduckgo.com/?q='+encodeURIComponent(v);}
var FX=/\.(m3u8|mpd|mp4|mkv|webm|m4v|mov|mp3|m4a|flac|ogg|opus|aac|wav|zip|7z|rar|apk|pdf|epub|torrent)(\?|#|$)/i;
function found(){var s={},n=0;function a(u){if(!u||/^(blob|data):/.test(u)||s[u])return;s[u]=1;n++;}
D.querySelectorAll('video,audio').forEach(function(v){if(v.getAttribute('src'))a(v.src);v.querySelectorAll('source[src]').forEach(function(x){a(x.src);});});
D.querySelectorAll('a[href]').forEach(function(x){if(FX.test(x.href))a(x.href);});
try{performance.getEntriesByType('resource').forEach(function(r){if(/\.(m3u8|mpd)(\?|$)/i.test(r.name)||r.initiatorType==='video'||r.initiatorType==='audio')a(r.name.split('#')[0]);});}catch(e){}return n;}

/* ---- what the page may do: the user's own tap on a link they can see goes through; the rest is asked about */
var tapT=-9999,link=null,pass=null,form=null,st={rule:'ask',site:''};
function tapped(){return now()-tapT<1500;}
function parse(u){try{return new URLc(u,D.baseURI);}catch(e){return null;}}
/* (As near as the page needs it: the shell's own site_of has the last word on what is asked.) */
function same(h){var m=location.hostname;if(h===m)return true;var s=st.site;return !!s&&(h===s||A(ends,h,['.'+s]));}
function web(u){return /^https?:/i.test(u);}
function seen(a){try{var r=A(gbr,a,[]),o=1,n=a;for(;n&&n.nodeType===1;n=n.parentElement)o*=+A(gcs,W,[n]).opacity;var words=(a.innerText||'').trim(),pic=A(qs,a,['img,svg,picture,video,canvas'])||A(gcs,W,[a]).backgroundImage!=='none';return !(o<.15||(!words&&!pic)||(r.width*r.height>innerWidth*innerHeight*.5&&words.length<3));}catch(e){return false;}}
function away(t){t=A(low,String(t||''),[]);return !!t&&t!=='_self'&&t!=='_top'&&t!=='_parent';}
function ask(kind,to,own,wide){cmd({act:'nav',kind:kind,to:A(sub,to,[0,6000]),tap:tapped(),link:!!own,popup:!!wide});}
on(W,'pointerdown',function(e){if(trusted(e))tapT=now();});on(W,'pointerup',function(e){if(trusted(e))tapT=now();});on(W,'keydown',function(e){if(trusted(e)&&(e.key==='Enter'||e.key===' '))tapT=now();});
function click(e){var x=target(e),a=null;try{a=x&&x.nodeType===1?A(clo,x,['a[href]']):null;}catch(q){}link=null;if(!a||!(a instanceof HTMLAnchorElement))return;var to=href(a);if(trusted(e)){tapT=now();link={u:to,t:now(),ok:seen(a)};}
if(A(ga,a,['download'])!==null||!/^[a-z][a-z0-9+.-]*:/i.test(to)||/^(javascript|blob|data|about):/i.test(to))return;
/* (Asked for by the user in so many ways: the middle button, Ctrl or Command with a click.) */
var own=trusted(e)&&(e.button===1||e.ctrlKey||e.metaKey);if(e.button===2||(!own&&!away(A(ga,a,['target']))))return;if(!web(to))return;
stop(e);if(own&&link.ok)cmd({act:'tab',url:to});else if(tapped())ask('open',to,link&&link.ok,false);else cmd({act:'drop',kind:'open',to:to});}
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
var IC={back:'M15 18l-6-6 6-6',forward:'M9 18l6-6-6-6',close:'M18 6L6 18M6 6l12 12',plus:'M12 5v14M5 12h14',reload:'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',menu:'M12 5h.01M12 12h.01M12 19h.01',up:'M6 15l6-6 6 6',down:'M6 9l6 6 6-6',bookmark:'M6 4h12v16l-6-4-6 4z',globe:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',private:'M3 3l18 18M10.6 5.1A10 10 0 0 1 22 12a13 13 0 0 1-2.2 3.2M6.6 6.6A13 13 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2',search:'M3 11a8 8 0 1 0 16 0a8 8 0 1 0-16 0M21 21l-4.3-4.3',clock:'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 7v5l3 2',shield:'M12 3l8 3v6c0 5-3.5 8-8 9c-4.5-1-8-4-8-9V6z',copy:'M10 8h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2h9.3A2 2 0 0 1 16 4',external:'M15 3h6v6M10 14L21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6',grab:'M12 4v11M7 11l5 5 5-5M5 20h14',sites:'M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0',trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',tabs:'M8 4h11a1 1 0 0 1 1 1v11M5 8h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z'};
var CSS=':host{all:initial}*{box-sizing:border-box}'
+'.k{--bg:#fef7ff;--fg:#1d1b20;--box:#f3edf7;--hi:#e6e0e9;--mu:#49454f;--ac:#6750a4;--on:#fff;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:8px;color:var(--fg);font:14px/1.45 system-ui,"Segoe UI",sans-serif;text-align:start}'
+'@media (prefers-color-scheme:dark){.k{--bg:#141218;--fg:#e6e0e9;--box:#211f26;--hi:#36343b;--mu:#cac4d0;--ac:#d0bcff;--on:#381e72}}'
+'[hidden]{display:none!important}form,.p{background:var(--box);box-shadow:0 3px 14px rgba(0,0,0,.34)}form{display:flex;align-items:center;gap:2px;height:48px;padding:0 4px;border-radius:24px;user-select:none;margin:0}'
+'button{all:unset;box-sizing:border-box;min-width:40px;height:40px;padding:0 8px;border-radius:20px;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;white-space:nowrap;color:inherit;font:inherit}'
+'button:hover{background:var(--hi)}button:focus-visible,.r:focus-visible{outline:2px solid var(--ac);outline-offset:1px}button:disabled{opacity:.38;cursor:default;background:none}svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;flex:none}.on svg{fill:var(--ac);stroke:var(--ac)}.m svg{stroke-width:3}.rtl .f svg{transform:scaleX(-1)}'
+'.n{border:2px solid currentColor;border-radius:6px;min-width:22px;height:22px;display:grid;place-items:center;font-weight:700;font-size:12px;padding:0 3px}'
+'input{all:unset;box-sizing:border-box;width:200px;height:36px;border-radius:18px;background:var(--bg);color:var(--fg);padding:0 14px;font:inherit;direction:ltr;text-align:left;cursor:text;transition:width .15s;overflow:hidden}input:focus{width:360px;outline:2px solid var(--ac)}.find input{direction:inherit;text-align:start}'
+'.p{border-radius:20px;padding:10px;width:400px;max-width:calc(100vw - 24px);max-height:min(560px,calc(100vh - 90px));overflow:auto}.p h2{font-size:17px;margin:4px 8px 8px;font-weight:700}'
+'.r{display:flex;align-items:center;gap:12px;min-height:44px;padding:4px 8px;border-radius:12px;cursor:pointer}.r:hover{background:var(--hi)}.r>span{flex:1;min-width:0}.r b,.r small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;unicode-bidi:plaintext;text-align:start}.r small{color:var(--mu);font-size:12.5px}.r.cur{background:var(--hi)}'
+'.w{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px;margin-top:8px}.w button{background:var(--hi);font-weight:600;white-space:normal;text-align:center;line-height:1.2;height:auto;min-height:40px;padding:6px 10px}.w button:hover{filter:brightness(1.08)}.w .pri{background:var(--ac);color:var(--on)}'
+'.h{color:var(--mu);font-size:13px;margin:8px 8px 2px}.ask{width:460px;padding:16px}.ask .t{color:var(--mu)}.ask .s{font-size:22px;font-weight:700;direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere;user-select:text;margin:2px 0}.rtl .ask .s,.rtl .ask .a{text-align:right}.ask .s i{font-style:normal;color:var(--mu)}.ask .a{direction:ltr;color:var(--mu);font-size:13px;overflow-wrap:anywhere;max-height:84px;overflow:auto;user-select:text}.ask .x{color:var(--ac);font-weight:600;margin-top:6px}'
+'.sw{width:40px;height:24px;border-radius:12px;background:var(--hi);border:2px solid var(--mu);position:relative}.r>.sw{flex:none}.sw:after{content:"";position:absolute;width:12px;height:12px;border-radius:50%;background:var(--mu);top:4px;inset-inline-start:4px;transition:.15s}.sw.y{background:var(--ac);border-color:var(--ac)}.sw.y:after{background:var(--on);inset-inline-start:19px}'
+'.say{padding:8px 16px;border-radius:20px;background:var(--fg);color:var(--bg)}@media (max-width:760px){input{width:120px}input:focus{width:200px}}@media (prefers-reduced-motion:reduce){*{transition:none!important}}';
function el(t,c,x){var e=A(ce,D,[t]);if(c)A(sa,e,['class',c]);if(x!==undefined&&x!==null)setText(e,x);return e;}
function add(p){for(var i=1;i<arguments.length;i++)if(arguments[i])A(ap,p,[arguments[i]]);return p;}
function icon(n){var NS='http://www.w3.org/2000/svg',s=A(cns,D,[NS,'svg']),p=A(cns,D,[NS,'path']);A(sa,s,['viewBox','0 0 24 24']);A(sa,p,['d',IC[n]||'']);return add(s,p);}
function empty(e){var c;while((c=first(e)))A(rm,e,[c]);return e;}
function btn(n,t,fn,c){var b=el('button',c);A(sa,b,['type','button']);A(sa,b,['title',t]);A(sa,b,['aria-label',t]);if(n)add(b,icon(n));on(b,'click',function(e){if(trusted(e))fn(e);});return b;}
function word(t,fn,c){var b=el('button',c,t);A(sa,b,['type','button']);on(b,'click',function(e){if(trusted(e))fn(e);});return b;}
function row(n,t,d,fn,end){var r=el('div','r');A(sa,r,['role','button']);A(sa,r,['tabindex','0']);if(n)add(r,icon(n));var s=el('span');add(s,el('b','',t),d?el('small','',d):null);add(r,s,end);on(r,'click',function(e){if(trusted(e)&&!(end&&inEnd(e,end)))fn(e);});on(r,'keydown',function(e){if(trusted(e)&&target(e)===r&&(e.key==='Enter'||e.key===' ')){stop(e);fn(e);}});return r;}
function inEnd(e,end){var n=target(e);while(n){if(n===end)return n.nodeName==='BUTTON';n=parent(n);}return false;}
var box=el('div',C.rtl||L.rtl?'k rtl':'k');A(sa,box,['dir',C.rtl||L.rtl?'rtl':'ltr']);if(L.bg)A(sa,box,['style','--bg:'+L.bg+';--fg:'+L.fg+';--box:'+L.box+';--hi:'+L.high+';--mu:'+L.muted+';--ac:'+L.accent+';--on:'+L.onAccent]);
var f=el('form'),panel=el('div','p'),askB=el('div','p ask'),findF=el('form','find'),note=el('div','say');setHid(panel,true);setHid(askB,true);setHid(findF,true);setHid(note,true);A(sa,askB,['role','alertdialog']);
var bk=btn('back',w('back','Back'),function(){history.back();},'f'),fw=btn('forward',w('forward','Forward'),function(){history.forward();},'f'),rl=btn('reload',w('reload','Reload'),function(){location.reload();});
var a=el('input');a.spellcheck=false;A(sa,a,['autocomplete','off']);A(sa,a,['placeholder',w('address','Address or search')]);A(sa,a,['aria-label',w('address','Address or search')]);setVal(a,location.href);
var tb=btn('',w('tabs','Tabs'),function(){show('tabs');}),tn=el('span','n','1');add(tb,tn);var mk=btn('bookmark',w('bookmark','Add a bookmark'),function(){cmd({act:'mark',on:!st.marked});}),gb=btn('grab',w('grab','Grab links'),function(){cmd('grab');}),gc=el('span','',''),mn=btn('menu',w('menu','Menu'),function(){show('menu');},'m'),mc=el('span','','');add(gb,gc);add(mn,mc);
add(f,bk,fw,rl,a,tb,mk,gb,mn);on(a,'focus',function(){var was=getVal(a);A(sT,W,[function(){if(getVal(a)===was)a.select();},0]);});
on(f,'submit',function(e){stop(e);A(sip,e,[]);if(!trusted(e))return;var to=addr(getVal(a));if(to)cmd({act:'go',url:to});a.blur();});
/* (Find in page: every match lit where the page can light them, the one in hand scrolled to.) */
var fi=el('input'),fc=el('span','',''),hits=[],at=0,sheet=null;A(sa,fi,['placeholder',w('find','Find in page')]);A(sa,fi,['aria-label',w('find','Find in page')]);
function light(){var hl=W.CSS&&CSS_H();if(!hl)return;hl.delete('kt-find');hl.delete('kt-at');if(!hits.length)return;var all=new Highlight();for(var i=0;i<hits.length;i++)all.add(hits[i]);hl.set('kt-find',all);var one=new Highlight(hits[at]);one.priority=1;hl.set('kt-at',one);}
function CSS_H(){return window.CSS.highlights&&window.Highlight?window.CSS.highlights:null;}
function find(q){hits=[];at=0;q=A(low,q,[]);if(q&&D.body){if(!sheet&&CSS_H())try{sheet=new CSSStyleSheet();sheet.replaceSync('::highlight(kt-find){background-color:#a8d5ff;color:#001d33}::highlight(kt-at){background-color:#0b57d0;color:#fff}');D.adoptedStyleSheets=D.adoptedStyleSheets.concat(sheet);}catch(e){}
var t=D.createTreeWalker(D.body,4),n;while((n=t.nextNode())&&hits.length<2000){var s=n.data.toLowerCase(),i=s.indexOf(q);if(i<0||s.length!==n.data.length)continue;var pe=n.parentElement;if(!pe||/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(pe.nodeName)||(pe.checkVisibility&&!pe.checkVisibility()))continue;for(;i>=0&&hits.length<2000;i=s.indexOf(q,i+q.length)){var r=D.createRange();r.setStart(n,i);r.setEnd(n,i+q.length);hits.push(r);}}}step(0);}
function step(d){if(hits.length){at=(at+d+hits.length)%hits.length;var r=hits[at].getBoundingClientRect();if(r.top<60||r.bottom>innerHeight-90)scrollBy({top:r.top-innerHeight/2});}light();setText(fc,!getVal(fi)?'':hits.length?num(at+1)+' / '+num(hits.length):w('findNone','Nothing found'));}
function finder(o){setHid(findF,!o);if(o){setHid(panel,true);A(sT,W,[function(){fi.focus();fi.select();},0]);if(getVal(fi))find(getVal(fi));}else{hits=[];light();}}
add(findF,fi,fc,btn('up',w('prev','Previous'),function(){step(-1);}),btn('down',w('next','Next'),function(){step(1);}),btn('close',w('dontOpen','Close'),function(){finder(false);}));on(fi,'input',function(){find(getVal(fi));});on(findF,'submit',function(e){stop(e);A(sip,e,[]);step(1);});on(fi,'keydown',function(e){if(e.key==='Enter'&&e.shiftKey){stop(e);step(-1);}});
/* ---- the panels: tabs, bookmarks, history, the menu */
var what='';function shut(){what='';setHid(panel,true);}
function show(k){if(what===k){shut();return;}what=k;finder(false);if(k==='bookmarks'||k==='history')cmd('lists');draw();setHid(panel,false);}
function open(u){shut();cmd({act:'go',url:u});}
function draw(){if(!what)return;empty(panel);var i,x,l;
if(what==='tabs'){add(panel,el('h2','',w('tabs','Tabs')));l=st.tabs||[];for(i=0;i<l.length;i++)(function(x){var r=row(x.private?'private':'globe',x.title||x.url,x.url,function(){shut();cmd({act:'show',id:x.id});},btn('close',w('closeTab','Close tab'),function(){cmd({act:'close',id:x.id});}));if(x.active)A(sa,r,['class','r cur']);add(panel,r);})(l[i]);
var g=el('div','w');add(g,word(w('newPrivate','New private tab'),function(){shut();cmd({act:'new',private:true});}),word(w('newTab','New tab'),function(){shut();cmd({act:'new'});},'pri'));add(panel,g);return;}
if(what==='bookmarks'||what==='history'){var marks=what==='bookmarks';add(panel,el('h2','',marks?w('bookmarks','Bookmarks'):w('history','History')));l=st[what]||[];if(!l.length){add(panel,el('div','h',marks?w('noBookmarks','No bookmarks yet.'):w('noHistory','No pages opened yet.')));return;}
for(i=0;i<l.length;i++)(function(x){add(panel,row(marks?'bookmark':'clock',x.title||x.url,x.url,function(){open(x.url);},btn('trash',w('remove','Remove'),function(){cmd({act:marks?'unmark':'forget',url:x.url});})));})(l[i]);if(!marks){var c=el('div','w');add(c,word(w('clearHistory','Clear history'),function(){cmd('clearHistory');}));add(panel,c);}return;}
if(what==='blocked'){add(panel,el('h2','',fill(w('blockedN','Blocked on this page: {n}'),'n',num(st.dropped||0))));l=st.drops||[];for(i=l.length-1;i>=0;i--)(function(x){var u=x[1],p=u?parse(u):null;add(panel,row('shield',p&&uHost(p)||u||w('askOpen','This page wants to open a new window'),u,function(){if(web(u)){shut();cmd({act:'tab',url:u});}}));})(l[i]);return;}
add(panel,row('plus',w('newTab','New tab'),'',function(){shut();cmd({act:'new'});}),row('private',w('newPrivate','New private tab'),'',function(){shut();cmd({act:'new',private:true});}),row('bookmark',w('bookmarks','Bookmarks'),'',function(){show('bookmarks');}),row('clock',w('history','History'),'',function(){show('history');}),row('search',w('find','Find in page'),'',function(){finder(true);shut();}));
add(panel,row('shield',w('adblockPc','Block known ad sites'),'',function(){cmd({act:'adblock',on:!st.adblock});},el('span',st.adblock?'sw y':'sw')));
if(st.site){add(panel,el('div','h',fill(w('thisSite','When {site} opens another site or app'),'site','\u2068'+st.site+'\u2069')));var s=el('div','w'),R=[['ask',w('ruleAsk','Ask')],['allow',w('ruleAllow','Allow')],['block',w('ruleBlock','Block')]];for(i=0;i<3;i++)(function(x){add(s,word(x[1],function(){cmd({act:'rule',site:st.site,rule:x[0]});},st.rule===x[0]?'pri':''));})(R[i]);add(panel,s);}
if(st.dropped)add(panel,row('shield',fill(w('blockedN','Blocked on this page: {n}'),'n',num(st.dropped)),'',function(){show('blocked');}));
add(panel,row('sites',w('sites','Choices for sites'),'',function(){shut();cmd('sites');}),row('copy',w('copyLink','Copy link'),'',function(){shut();cmd('copy');say(w('copied','Copied'));}),row('external',w('external','Open in the system’s browser'),'',function(){shut();cmd('external');}));}
var sayT=0;function say(t){setText(note,t);setHid(note,false);W.clearTimeout(sayT);sayT=A(sT,W,[function(){setHid(note,true);},2600]);}
/* ---- the box: where the page wants to go, the site large, the whole address under it */
function drawAsk(q){empty(askB);if(!q){setHid(askB,true);return;}var app=q.kind==='app',h=q.host||'',s=q.site||'',i=h.length-s.length;
add(askB,el('div','t',app?w('askApp','This page wants to open another app'):q.kind==='open'?w('askOpen','This page wants to open a new window'):w('askLeave','This page wants to take you to another site')));
var big=el('div','s');if(app||!h)setText(big,app?q.app:q.to);else{if(i>0)add(big,el('i','',A(sub,h,[0,i])));add(big,el('span','',A(sub,h,[i>0?i:0])));}add(askB,big,el('div','a',q.to));if(q.more)add(askB,el('div','x',fill(w('alsoBlocked','Also blocked: {n}'),'n',num(q.more))));
function ans(h){return function(){drawAsk(null);cmd({act:'answer',how:h});};}
var r1=el('div','w'),r2=el('div','w');if(!app||q.back)add(r1,word(w('openHere','Open here'),ans('here')));add(r1,app?word(w('openApp','Open the app'),ans('app')):word(w('openTab','Open in a new tab'),ans('tab')));add(r2,word(w('copy','Copy'),function(){cmd({act:'copy',url:q.to});say(w('copied','Copied'));}),word(w('dontOpen','Don’t open'),ans('')  ,'pri'));add(askB,r1,r2);
var b=app?q.page:s;if(b)add(askB,row('shield',fill(w('blockSite','Block {site}'),'site','\u2068'+b+'\u2069'),'',ans('block')));if(!app&&q.page)add(askB,row('sites',fill(w('allowSite','Always allow on {site}'),'site','\u2068'+q.page+'\u2069'),'',ans('allow')));setHid(askB,false);}
/* ---- the shell's word */
S.bar=function(t,o){if(t!==CMD)return;S.free();if(o.op==='ask')drawAsk(o.ask);else if(o.op==='go')go(o.url);else if(o.op==='popup')A(wo,W,[o.url,'_blank','popup,width=520,height=680']);else if(o.op==='say')say(w(o.word,o.en));else if(o.op==='state'){for(var k in o)st[k]=o[k];paint();draw();}};
function paint(){setText(tn,num(st.tabs?st.tabs.length:1));A(sa,mk,['class',st.marked?'on':'']);var m=st.marked?w('unbookmark','Remove the bookmark'):w('bookmark','Add a bookmark');A(sa,mk,['title',m]);A(sa,mk,['aria-label',m]);setText(mc,st.dropped?num(st.dropped):'');}
var gn=-1;function upd(){if(D.activeElement!==host)setVal(a,location.href);if(nv&&'canGoBack' in nv){setDis(bk,!nv.canGoBack);setDis(fw,!nv.canGoForward);}
var n=0;try{n=found();}catch(e){}if(n!==gn){gn=n;setText(gc,n?num(n):'');var g=n?fill(w('grabHint','Grab links; media seen on this page: {n}'),'n',num(n)):w('grab','Grab links');A(sa,gb,['title',g]);A(sa,gb,['aria-label',g]);}}
var host=A(ce,D,['kt-browser-bar']);host.id='kt-browser-bar';host.style.cssText='all:initial;position:fixed;z-index:2147483647;bottom:12px;'+(C.rtl||L.rtl?'right':'left')+':12px;';
var root=A(ash,host,[{mode:'closed'}]);try{var cs=new CSSStyleSheet();cs.replaceSync(CSS);root.adoptedStyleSheets=[cs];}catch(e){add(root,el('style','',CSS));}
add(box,f,findF,panel,askB,note);add(root,box);
function bar(){var r=D.documentElement;if(!r)return;if(!host.isConnected){A(ap,r,[host]);upd();}}
(function early(){if(D.documentElement)bar();else A(sT,W,[early,50]);})();if(D.readyState==='loading')on(D,'DOMContentLoaded',bar);A(sI,W,[function(){bar();upd();},1000]);
on(D,'pointerdown',function(e){if(trusted(e)&&target(e)!==host&&what)shut();});
on(D,'keydown',function(e){if(!trusted(e))return;var k=A(low,String(e.key||''),[]),c=e.ctrlKey||e.metaKey;
if(k==='escape'){if(what)shut();else if(!findF.hidden)finder(false);return;}
if(e.altKey&&!c){if(e.key==='ArrowLeft'){stop(e);history.back();}else if(e.key==='ArrowRight'){stop(e);history.forward();}return;}
if(c&&k==='tab'){stop(e);cmd({act:'next',d:e.shiftKey?-1:1});return;}
if(c&&!e.altKey&&e.shiftKey&&(k==='n'||k==='p')){stop(e);cmd({act:'new',private:true});return;}
if(c&&!e.altKey&&!e.shiftKey){if(k==='g'){stop(e);cmd('grab');}else if(k==='l'){stop(e);a.focus();}else if(k==='f'){stop(e);finder(true);}else if(k==='t'){stop(e);cmd({act:'new'});}else if(k==='w'){stop(e);cmd({act:'close',id:''});}else if(k==='d'){stop(e);cmd({act:'mark',on:!st.marked});}else if(k==='h'){stop(e);show('history');}}
else if(e.key==='F5'&&!c&&!e.altKey){stop(e);location.reload();}});
var lastT='',lastU='';function title(){var t=D.title||location.href;if(t===lastT&&location.href===lastU)return;lastT=t;lastU=location.href;S.send('t'+A(n2s,nw(),[36])+A(n2s,mfl(rnd()*1e6),[36]),{title:A(sub,t,[0,200]),ua:navigator.userAgent},null,'t');}
A(sI,W,[title,1000]);if(D.readyState!=='loading')title();else on(D,'DOMContentLoaded',title);})();
