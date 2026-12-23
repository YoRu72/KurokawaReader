(function(K,N,CH){var w=window;if(w[K])return w[K];
/* What is used is taken before the site's scripts run, and what is sent is built without what they could replace: the bar's token goes through here. */
var A=Reflect.apply,cca=String.prototype.charCodeAt,js=JSON.stringify,nw=Date.now,sT=w.setTimeout,cT=w.clearTimeout,ael=w.addEventListener,sip=Event.prototype.stopImmediatePropagation,ceil=Math.ceil;
var head=null,cur=null,tm=0,siteAt=0,ours=false,AB='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
try{A(ael,w,['beforeunload',function(e){if(ours)A(sip,e,[]);else siteAt=nw();},true]);}catch(e){}
function b64u(n,at){var s='',i=0;for(;i<n;i+=3){var a=at(i),b=i+1<n?at(i+1):0,c=i+2<n?at(i+2):0;s+=AB[a>>2]+AB[(a&3)<<4|b>>4]+(i+1<n?AB[(b&15)<<2|c>>6]:'')+(i+2<n?AB[c&63]:'');}return s;}
function utf8(s){var o={__proto__:null},n=0;for(var i=0;i<s.length;i++){var c=A(cca,s,[i]);if(c>=0xd800&&c<0xdc00&&i+1<s.length){var d=A(cca,s,[i+1]);if(d>=0xdc00&&d<0xe000){c=0x10000+((c-0xd800)<<10)+(d-0xdc00);i++;}}
if(c<128)o[n++]=c;else if(c<2048){o[n++]=192|c>>6;o[n++]=128|c&63;}else if(c<65536){o[n++]=224|c>>12;o[n++]=128|c>>6&63;o[n++]=128|c&63;}else{o[n++]=240|c>>18;o[n++]=128|c>>12&63;o[n++]=128|c>>6&63;o[n++]=128|c&63;}}
return b64u(n,function(k){return o[k];});}
function put(u,id,k){var x={__proto__:null,u:u,t:0,id:id,k:k,next:null};if(!head){head=x;return;}var t=head;while(t.next)t=t.next;t.next=x;}
function next(){if(cur||!head)return;cur=head;head=head.next;fire();}
function fire(){A(cT,w,[tm]);var c=cur;if(!c)return;if(nw()-siteAt<8000){tm=A(sT,w,[fire,500]);return;}ours=true;try{w.location.href=c.u;}catch(e){}ours=false;tm=A(sT,w,[function(){if(cur!==c)return;if(++c.t<8)fire();else{cur=null;next();}},2000]);}
var api={__proto__:null,send:function(rid,meta,body,kind){if(kind){var p=null,x=head;while(x){if(x.k===kind){if(p)p.next=x.next;else head=x.next;}else p=x;x=x.next;}}
var n=body?ceil(body.length/CH):0,total=1+n,base='https://kr-lane.invalid/'+N+'/'+rid+'/',m={__proto__:null};for(var k in meta)m[k]=meta[k];
put(base+'0/'+total+'?'+utf8(js(m)),rid+'/0',kind||'');
for(var i=0;i<n;i++)(function(o){put(base+(i+1)+'/'+total+'?'+b64u(o.length,function(k){return o[k];}),rid+'/'+(i+1),'');})(body.subarray(i*CH,(i+1)*CH));next();},
ack:function(id){if(cur&&cur.id===id){A(cT,w,[tm]);cur=null;next();}},
/* (A try of the site's own that was refused: the page stays, and messages need not wait for it to leave.) */
free:function(){siteAt=0;}};
var run=null;Object.defineProperty(api,'bar',{set:function(f){if(!run)run=f;}});
/* The shell's word to the bar, known by the bar's own token. */
api.run=function(t,o){return run?run(t,o):undefined;};
Object.freeze(api);try{Object.defineProperty(w,K,{value:api});}catch(e){w[K]=api;}return api;})
