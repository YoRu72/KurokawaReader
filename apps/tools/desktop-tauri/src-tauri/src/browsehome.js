/* Set into browsebar.js near its end, in its closure: the start page (drawn over a blank page: the tabs to go on with,
   the bookmarks as tiles, the last sites; nothing is fetched for it) and the lists over any page — what fits the words
   typed, the tabs, bookmarks in folders, history by day, a site's own sheet. browser.rs says what is in them. */
/* ---- moved by the mouse: the thing dragged stands where it would land; over a folder, the folder takes it */
var dr=null,mvd=-9999;function moved(){return now()-mvd<250;}function dragging(){return !!dr&&dr.on;}
function cls(e,c,on){var l=(A(ga,e,['class'])||'').split(' ').filter(function(x){return x&&x!==c;});if(on)l.push(c);A(sa,e,['class',l.join(' ')]);}
function drag(e,grp,key,folder,drop){var it={el:e,key:key,fo:folder};put(grp,it);if(!folder)on(e,'pointerdown',function(v){if(trusted(v)&&eB(v)===0&&eP(v)!=='touch'&&!inButton(v,e))dr={it:it,grp:grp,x:eX(v),y:eY(v),on:false,into:null,drop:drop};});}
function inButton(e,till){var n=target(e);while(n&&n!==till){if(nName(n)==='BUTTON')return true;n=parent(n);}return false;}
on(D,'pointermove',function(e){if(!dr||!trusted(e))return;if(!dr.on){if(Math.abs(e.clientX-dr.x)+Math.abs(e.clientY-dr.y)<7)return;dr.on=true;cls(dr.it.el,'held',true);}
var g=dr.grp,over=null,i;for(i=0;i<g.length&&!over;i++){var r=A(gbr,g[i].el,[]);if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)over=g[i];}
if(dr.into&&dr.into!==over){cls(dr.into.el,'into',false);dr.into=null;}if(!over||over===dr.it)return;if(over.fo){if(!dr.into){dr.into=over;cls(over.el,'into',true);}return;}
var from=at2(g,dr.it),to=at2(g,over),k;A(ib,parent(over.el),[dr.it.el,from<to?nextS(over.el):over.el]);for(k=from;k<to;k++)g[k]=g[k+1];for(k=from;k>to;k--)g[k]=g[k-1];g[to]=dr.it;});
function dropped(e){var d=dr;dr=null;if(!d||!d.on)return;mvd=now();cls(d.it.el,'held',false);if(d.into)cls(d.into.el,'into',false);if(e.type!=='pointerup'){draw();return;}var n=d.grp[at2(d.grp,d.it)+1];if(d.into)d.drop(null,d.into.key);else d.drop(n?n.key:'',null);}
on(D,'pointerup',dropped);on(D,'pointercancel',dropped);

/* ---- the start page */
var st0=null,homeWas='';
function setHome(o){if(!o){if(home){home=null;homeWas='';if(st0)A(rm,box,[st0]);st0=null;dress();}return;}
var was=jstr(o);if(home&&was===homeWas){return;}var firstT=!home;home=o;homeWas=was;if(st0)A(rm,box,[st0]);st0=el('div','st');add(box,st0);var i,l;
if(o.private)add(st0,el('div','em',w('privateHint','Keeps no history; its sign-ins are forgotten when it is closed.')));
l=o.open||[];if(l.length){add(st0,head(w('goOn','Go on where you were'),null,o.tabs>l.length?[word(fill(w('allTabs','All tabs: {n}'),'n',num(o.tabs)),function(){show('tabs');},'go')]:null));for(i=0;i<l.length;i++)(function(x){add(st0,row(letter(x),x.name,x.under,function(){cmd({act:'show',id:x.id});}));})(l[i]);}
var fo=o.folders||[],m=o.marks||[];if(fo.length||m.length){add(st0,head(w('bookmarks','Bookmarks'),null,[word(w('all','Show all'),function(){show('bookmarks');},'go')]));var g=el('div','g'),grp=list();
for(i=0;i<fo.length;i++)(function(n){var t=tile(null,n,function(){show('bookmarks',n);},function(){show('folder',n);});drag(t,grp,n,true);add(g,t);})(fo[i]);
for(i=0;i<m.length;i++)(function(x){var t=page(tile(x,x.name,function(){open(x.url);},function(){show('edit',x);}),x.url);drag(t,grp,x.url,false,function(next,into){cmd(into!==null?{act:'moveMark',url:x.url,folder:into}:{act:'moveMark',url:x.url,before:next||o.next||''});});add(g,t);})(m[i]);add(st0,g);}
l=o.last||[];if(l.length){add(st0,head(w('lastSites','Last sites'),null,[word(w('history','History'),function(){show('history');},'go')]));for(i=0;i<l.length;i++)(function(x){add(st0,page(row(letter(x),x.name,x.under,function(){open(x.url);}),x.url));})(l[i]);}
if(!o.private&&!(o.open||[]).length&&!fo.length&&!m.length&&!l.length)add(st0,el('div','em',w('startEmpty','Your bookmarks, your last sites and the tabs you left open will be here')));
if(firstT){dress();setVal(a,'');A(sT,W,[function(){if(home&&!what)A(foc,a,[]);},30]);}}
function tile(x,name,fn,more){var t=el('div','t');A(sa,t,['role','button']);A(sa,t,['tabindex','0']);A(sa,t,['title',name]);if(x)add(t,letter(x));else add(t,add(el('i','l fo'),icon('folder')));add(t,el('span','',name));on(t,'click',function(e){if(trusted(e)&&!moved())fn();});on(t,'keydown',function(e){if(trusted(e)&&(eK(e)==='Enter'||eK(e)===' ')){stop(e);fn();}});on(t,'contextmenu',function(e){stop(e);if(trusted(e))more();});return t;}

/* ---- what fits the words typed */
function drawFound(){picks=list();var v=q(),none=fresh();function one(r,go){if(picks.length===pick)cls(r,'cur',true);put(picks,go);add(panel,r);}
if(none){var pg=function(){cmd('paste');};one(row('paste',w('pasteGo','Paste and go'),'',pg),pg);}
if(!(none&&home)&&(foundQ===(none?'':v)||!none))for(var i=0;i<found2.length;i++)(function(x){var tab=x.kind==='tab',go=function(){shut();if(tab)cmd({act:'show',id:x.id,leave:!!home});else open(x.url);},r=row(letter(x),x.name,tab?w('goToTab','Go to that tab')+(x.under?' · '+x.under:''):x.under,go,tab?null:btn('into',w('intoField','Put in the address field'),function(){setVal(a,x.url);A(foc,a,[]);typed();},'f'));one(tab?r:page(r,x.url),go);})(found2[i]);
if(none)return;var to=addr(v,st.engine),s=(st.engine||'https://duckduckgo.com/?q=')+enc(v),go2=function(u){return function(){shut();A(blu,a,[]);load(true);off({act:'go',url:u});};};
if(to&&to!==s&&web(to))one(row('globe',fill(w('openIt','Open {url}'),'url','\u2068'+A(sub,to,[is(/^https:/i,to)?8:7])+'\u2069'),'',go2(to)),go2(to));one(row('search',fill(w('searchFor','Search for «{q}»'),'q','\u2068'+v+'\u2069'),st.engineName||'duckduckgo.com',go2(s)),go2(s));}

/* ---- the tabs, the private ones apart: dragged to another place, closed by × or the middle button */
function drawTabs(){var l=st.tabs||[];add(panel,head(w('tabs','Tabs'),null,(st.closed||[]).length?[btn('clock',w('closedTabs','Closed lately'),function(){show('closed');})]:null));part(false);part(true);
function part(p){var grp=list(),n=0;for(var i=0;i<l.length;i++)if(!!l[i].private===p)n++;if(p&&n)add(panel,el('div','h',fill(w('privateN','Private: {n}'),'n',num(n))));
for(i=0;i<l.length;i++)(function(x){if(!!x.private!==p)return;var r=row(x.start?'tabs':p?'private':letter(x),x.start?w('newTab','New tab'):x.name,x.under,function(){shut();cmd({act:'show',id:x.id});},btn('close',w('closeTab','Close tab'),function(){cmd({act:'close',id:x.id});}));if(x.active)A(sa,r,['class','r cur']);on(r,'auxclick',function(e){if(trusted(e)&&eB(e)===1){stop(e);cmd({act:'close',id:x.id});}});drag(r,grp,x.id,false,function(next){cmd({act:'moveTab',id:x.id,before:next});});add(panel,r);})(l[i]);}
var g=el('div','w');add(g,word(w('newPrivate','New private tab'),function(){shut();cmd({act:'new',private:true});}),word(w('newTab','New tab'),function(){shut();cmd({act:'new'});},'pri'));add(panel,g);
if(l.length>1){var g2=el('div','w');add(g2,word(w('closeOthers','Close the others'),function(){shut();cmd({act:'closeMany',keep:true});}),word(w('closeAll','Close all tabs'),function(){shut();cmd({act:'closeMany'});}));add(panel,g2);}}
function drawClosed(){var l=st.closed||[];add(panel,head(w('closedTabs','Closed lately'),function(){show('tabs');}));for(var i=0;i<l.length;i++)(function(x,i){add(panel,row(letter(x),x.name,x.under,function(){shut();cmd({act:'reopen',i:i});}));})(l[i],i);if(l.length){var g=el('div','w');add(g,word(w('clearList','Clear the list'),function(){shut();cmd('clearClosed');}));add(panel,g);}}

/* ---- bookmarks and history: the field stays while what is under it is drawn again */
var find3='',lists=200,lst=null,lstOf='';
on(panel,'scroll',function(){if(what==='history'&&st.more&&sTop(panel)+cH(panel)>sH(panel)-300){st.more=false;lists+=200;cmd({act:'lists',q:find3,n:lists},'l');}});
function drawLists(){var marks=what==='bookmarks',key=what+'/'+arg;if(!lst||lstOf!==key){lstOf=key;empty(panel);
add(panel,marks?head(arg||w('bookmarks','Bookmarks'),arg?function(){show('bookmarks','');}:null,arg?[btn('edit',w('rename','Rename'),function(){show('folder',arg);})]:[btn('folder',w('newFolder','New folder'),function(){show('folder');})]):head(w('history','History'),null,[word(w('clearHistory','Clear history'),function(){cmd('clearHistory');},'go')]));
var i=el('input'),t=marks?w('findMarks','Search bookmarks'):w('findHistory','Search history');A(sa,i,['placeholder',t]);A(sa,i,['aria-label',t]);setVal(i,find3);on(i,'input',function(){find3=getVal(i);if(marks)drawLists();else cmd({act:'lists',q:find3,n:lists},'l');});lst=el('div');add(panel,i,lst);}
var top=sTop(panel);empty(lst);var l=st[what]||[],s=A(low,find3,[]),n=0,grp=list(),day='',k;
if(marks){var fo=st.folders||[];if(!arg)for(k=0;k<fo.length;k++)(function(f){if(s&&A(idx,A(low,f,[]),[s])<0)return;n++;var r=row('folder',f,'',function(){show('bookmarks',f);});drag(r,grp,f,true);add(lst,r);})(fo[k]);
for(k=0;k<l.length;k++)(function(x){if(s?A(idx,A(low,x.name+' '+x.url,[]),[s])<0:(x.folder||'')!==arg)return;n++;var r=page(row(letter(x),x.name,x.under,function(){open(x.url);},btn('edit',w('edit','Edit'),function(){show('edit',x);})),x.url);if(!s)drag(r,grp,x.url,false,function(next,into){cmd(into!==null?{act:'moveMark',url:x.url,folder:into}:next?{act:'moveMark',url:x.url,before:next}:{act:'moveMark',url:x.url,folder:arg});});add(lst,r);})(l[k]);}
else for(k=0;k<l.length;k++)(function(x){var d=dayOf(x.at);if(d!==day){day=d;add(lst,el('div','h',d));}n++;add(lst,page(row(letter(x),x.name,x.under,function(){open(x.url);},btn('trash',w('remove','Remove'),function(){show('entry',x);})),x.url));})(l[k]);
if(!n)add(lst,el('div','em',s?w('findNone','Nothing found'):marks?arg?w('folderEmpty','Nothing in this folder yet'):w('noBookmarks','No bookmarks yet.'):w('noHistory','No pages opened yet.')));setTop(panel,top);}
function dayOf(at){var d=new DT(at||0),t=new DT(),k=function(x){return A(yr,x,[])+'/'+A(mo,x,[])+'/'+A(da,x,[]);};if(k(d)===k(t))return w('today','Today');A(sda,t,[A(da,t,[])-1]);if(k(d)===k(t))return w('yesterday','Yesterday');try{return num(dfm(new DTF((w('lang','en'))+'-u-nu-latn',{__proto__:null,weekday:'long',day:'numeric',month:'long',year:'numeric'}))(d));}catch(e){return k(d);}}
/* (One page of the history: it, or all of its site.) */
function drawEntry(){var x=arg;add(panel,head(x.name,function(){show('history');}),row('trash',w('remove','Remove'),'',function(){cmd({act:'forget',url:x.url});show('history');}),row('trash',fill(w('removeSite','Remove all of {site}'),'site','\u2068'+x.site+'\u2069'),'',function(){cmd({act:'forgetSite',site:x.site});show('history');}));}
function field(label,v){var i=el('input');setVal(i,v);A(sa,i,['aria-label',label]);add(panel,add(el('label','',label),i));return i;}
/* (An address reads from the left in Arabic too, its last slash last.) */
function ltr(i){A(sa,i,['dir','ltr']);return i;}
function drawEdit(){var x=arg,to=function(){show('bookmarks',x.folder||'');};add(panel,head(w('editMark','Edit the bookmark'),to));var n=field(w('name','Name'),x.name),u=ltr(field(w('url','Address'),x.url)),pickF=x.folder||'',g=el('div','ch'),nf;
function chips(){empty(g);var l=st.folders||[];for(var i=-1;i<l.length;i++)(function(f){add(g,word(f||w('noFolder','No folder'),function(){pickF=f;setVal(nf,'');chips();},f===pickF&&!getVal(nf)?'pri':''));})(i<0?'':l[i]);}
add(panel,el('div','h',w('folder','Folder')),g);nf=field(w('newFolder','New folder'),'');on(nf,'input',chips);chips();
function save(){var t=addr(getVal(u),'');cmd({act:'editMark',url:x.url,to:t&&web(t)?t:x.url,title:getVal(n),folder:getVal(nf)||pickF});x.folder=getVal(nf)||pickF;to();}
function enter(e){if(eK(e)==='Enter'){stop(e);save();}}on(n,'keydown',enter);on(u,'keydown',enter);on(nf,'keydown',enter);var r=el('div','w');add(r,word(w('remove','Remove'),function(){cmd({act:'unmark',url:x.url});to();}),word(w('save','Save'),save,'pri'));add(panel,r);}
/* (A folder: made, its name changed, taken away.) */
function drawFolder(){var f=arg;add(panel,head(f?w('rename','Rename'):w('newFolder','New folder'),function(){show('bookmarks',f);}));var n=field(w('name','Name'),f);function save(){var v=getVal(n);cmd(f?{act:'renameFolder',folder:f,name:v}:{act:'addFolder',name:v});show('bookmarks');}
on(n,'keydown',function(e){if(eK(e)==='Enter'){stop(e);save();}});var r=el('div','w');if(f)add(r,word(w('dropFolder','Remove the folder'),function(){cmd({act:'dropFolder',folder:f});show('bookmarks');}));add(r,word(w('save','Save'),save,'pri'));if(f)add(panel,el('div','h',w('dropFolderHint','Its bookmarks stay, outside any folder')));add(panel,r);A(sT,W,[function(){A(foc,n,[]);A(sel,n,[]);},0]);}

/* ---- what stands behind the address */
function drawSite(){var safe=location.protocol==='https:',i;add(panel,head('\u2066'+location.hostname+'\u2069'),row(safe?'lock':'info',safe?w('safe','Encrypted connection'):w('unsafe','Connection not encrypted'),safe?'':w('unsafeHint','What you send to this site can be read on the way'),function(){}));
if(st.dropped)add(panel,row('shield',fill(w('blockedN','Blocked on this page: {n}'),'n',num(st.dropped)),'',function(){show('blocked');}));
if(st.site){add(panel,el('div','h',fill(w('thisSite','When {site} opens another site or app'),'site','\u2068'+st.site+'\u2069')));var s=el('div','w'),R=[['ask',w('ruleAsk','Ask')],['allow',w('ruleAllow','Allow')],['block',w('ruleBlock','Block')]];for(i=0;i<3;i++)(function(x){add(s,word(x[1],function(){cmd({act:'rule',site:st.site,rule:x[0]});},st.rule===x[0]?'pri':''));})(R[i]);add(panel,s);}
if(st.cookies>=0){add(panel,row('cookie',fill(w('cookiesN','This site’s cookies: {n}'),'n',num(st.cookies)),'',function(){}));if(st.cookies){var g=el('div','w');add(g,word(w('cookies','Clear this site’s cookies'),function(){shut();cmd('clearCookies');}));add(panel,g);}}}
