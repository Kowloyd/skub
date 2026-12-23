{
const $=i=>document.getElementById(i),el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
const TR=8,ST=64,NF=9,PSIZE=TR*ST*NF+TR*2+1,DEF=[0,.8,1,0,.5,0,.5,0,.5],F=['on','poke','prob','time','tilt','melt','gate','chop','note'];
const NAMES=['Voice 1','Voice 2','Voice 3','Voice 4','Voice 5','EXT','MOD X','MOD Y'];
const HINT=['kick, bum','hi-hat, dron','snare, šum','režanje, cvrkut','bas, squelch'],KN=[['Tune','Chaos'],['Range','Cross'],['Clock','Noise'],['Growl','Chirp'],['Pitch','Squelch']];
const COL=['#ffe6cc','#ffc857','#ff9db0','#c3e88d','#8ecbff','#d9bfae','#8ff0d0','#8ff0d0'],muted={};
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),dur=g=>.05*2**(g*7.3219),copy=o=>JSON.parse(JSON.stringify(o)),R=Math.random;
const C={PARAM:0,FIELD:1,LEN:2,SLEW:3,GLB:4,RUN:5,RESET:6,CTLON:7,CTLMASK:8,CTL:9,CTLRST:10,CHAINLEN:11,CHAIN:12,NOTE:13,MSTART:15,MSTOP:16,MCONT:17,MPOS:18,SYNC:19,MIDI:20,NOTEMODE:21};

/* ---------- state ---------- */
const newPat=()=>({g:0,t:Array.from({length:TR},()=>({len:16,slew:1,s:Array.from({length:ST},()=>[...DEF])}))});
const pack=p=>({g:p.g,t:p.t.map(t=>({l:t.len,w:t.slew,s:Object.fromEntries(t.s.flatMap((s,i)=>s.some((v,k)=>v!==DEF[k])?[[i,s.map(v=>+v.toFixed(3))]]:[]))}))});
const num=(v,d,a=0,b=1)=>Number.isFinite(+v)&&v!==null?cl(+v,a,b):d;
const unpack=c=>{const p=newPat();if(!c||!Array.isArray(c.t))return p;p.g=Math.round(num(c.g,0,0,64));c.t.slice(0,TR).forEach((t,k)=>{p.t[k].len=Math.round(num(t?.l,16,1,64));p.t[k].slew=num(t?.w,1);
  for(const i in t?.s||{})if(+i>=0&&+i<ST&&Array.isArray(t.s[i]))p.t[k].s[+i]=DEF.map((d,f)=>num(t.s[i][f],d))});return p};
const flat=p=>{const a=new Float32Array(PSIZE);p.t.forEach((t,k)=>{t.s.forEach((s,i)=>a.set(s,(k*ST+i)*NF));a[TR*ST*NF+k]=t.len;a[TR*ST*NF+TR+k]=t.slew});a[PSIZE-1]=p.g;return a};
const basePanel=()=>{const a=Array(40).fill(0);for(let v=0;v<5;v++){a[v*5]=.8;a[v*5+1]=a[v*5+2]=.5;a[v*5+4]=1}a[25]=.7;a[26]=120;a[28]=4;a[36]=1;return a};
const fromFactory=f=>{const p=newPat(),a=basePanel();f.v.forEach((x,v)=>{a[v*5]=x[0];a[v*5+1]=x[1];a[v*5+2]=x[2];a[v*5+3]=f.o?f.o[v]:0;a[v*5+4]=f.m?f.m[v]:1});a[26]=f.bpm;(f.patch||[]).forEach((x,i)=>a[29+i]=x);p.g=f.glb||0;
  for(const k in f.t){const {line,d,at,o}=f.t[k],t=p.t[k-1];t.len=o.len||16;t.slew=o.slew??1;let hit=0;[...line].forEach((ch,i)=>{if(ch<'1')return;const s=t.s[i];s[0]=1;s[1]=ch/9;if(f.swing&&i%2)s[3]=f.swing;for(const src of [d,at[i]||{}])for(const n in src)s[F.indexOf(n)]=src[n];if(o.notes)s[8]=.5+o.notes[hit++%o.notes.length]/48})}
  return {panel:a,pat:pack(p)}};
let S={panel:basePanel(),pat:newPat(),bank:0,ptn:0,name:'',user:null},flash={},user={},sel=new Set([0]),trk=0,page=0,ctl=null,ctlMask=31,ctlVal=Array(NF).fill(null),clip=null,storeArm=false,chain=[],chainEdit=false,chainOn=false,status=null,sync=0,running=false,undo=[],redo=[],ready=false;
const isPlugin=!!window.__JUCE__?.backend;

/* ---------- engine bridge: the same commands go to WebAssembly here and to C++ inside the plugin ---------- */
let node=null,ctx=null,q=[],starting=null;
const flush=()=>{if(!q.length)return;const m=q;q=[];if(isPlugin)__JUCE__.backend.emitEvent('cmd',m);else node?.port.postMessage(m)};
const cmd=(o,a=0,b=0,c=0,d=0)=>{if(!isPlugin&&!node)return;if(!q.length)queueMicrotask(flush);q.push(o,a,b,c,d)};
const sendPat=(slot,p)=>{flush();const a=flat(p);if(isPlugin)__JUCE__.backend.emitEvent('pat',{slot,pat:Array.from(a)});else node?.port.postMessage({slot,pat:a})};
const pushAll=()=>{S.panel.forEach((v,i)=>i<37&&cmd(C.PARAM,i,v));sendPat(8,S.pat);cmd(C.CTLRST);cmd(C.CTLON,ctl?1:0);cmd(C.CTLMASK,ctlMask);ctlVal.forEach((v,i)=>v!=null&&cmd(C.CTL,i,v));noteMode(true);pushChain()};
const pushChain=()=>{if(chainOn){for(let i=0;i<8;i++)sendPat(i,unpack(flash[S.bank+'_'+i]));chain.forEach((p,i)=>cmd(C.CHAIN,i,p))}cmd(C.CHAINLEN,chainOn?chain.length:0)};
const b64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function audio(){ if(isPlugin)return; if(ctx){ctx.resume();return starting}
  ctx=new (window.AudioContext||webkitAudioContext)({latencyHint:'interactive'});ctx.resume();
  return starting=(async()=>{const wasm=b64($('wasm').textContent.trim()).buffer;let ok=false;
    const src=[()=>'data:text/javascript;base64,'+$('worklet').textContent.trim(),()=>URL.createObjectURL(new Blob([b64($('worklet').textContent.trim())],{type:'text/javascript'}))];
    if(location.protocol.startsWith('http'))src.unshift(()=>'worklet.js');
    if(ctx.audioWorklet)for(const f of src){try{await ctx.audioWorklet.addModule(f());node=new AudioWorkletNode(ctx,'skub',{numberOfInputs:0,outputChannelCount:[2],processorOptions:{wasm}});ok=true;break}catch(e){}}
    if(!ok)await mainThread(wasm);
    node.port.onmessage=e=>onStatus(e.data);node.connect(ctx.destination);pushAll();cmd(C.SYNC,sync)})()}
async function mainThread(wasm){ // last resort where worklets are blocked
  const x=(await WebAssembly.instantiate(wasm)).instance.exports;x.init(ctx.sampleRate);const sp=ctx.createScriptProcessor(1024,0,2);
  sp.port={postMessage(m){if(m.pat)new Float32Array(x.memory.buffer,x.pat(m.slot),m.pat.length).set(m.pat);else if(m.tick!=null)x.cmd(14,(ctx.currentTime-m.tick)*ctx.sampleRate,m.steps,m.gap*ctx.sampleRate,0);else for(let i=0;i<m.length;i+=5)x.cmd(m[i],m[i+1],m[i+2],m[i+3],m[i+4])}};
  sp.onaudioprocess=e=>{const o=e.outputBuffer;for(let k=0;k<1024;k+=512){x.process(512);const p=x.out(),b=x.memory.buffer;o.getChannelData(0).set(new Float32Array(b,p,512),k);o.getChannelData(1).set(new Float32Array(b,p+2048,512),k)}
    sp.port.onmessage?.({data:x.memory.buffer.slice(x.status(),x.status()+84)})};node=sp}
let lastHead=[];
function onStatus(b){const f=new Float32Array(b),n=new Int32Array(b);show({level:[...f.slice(0,8)],step:[...n.slice(8,16)],pos:f[16],running:n[17],chain:n[18],bpm:f[19],locked:n[20]})}
function show(s){status=s;s.at=performance.now();if(running!==!!s.running){running=!!s.running;drawRun()}
  for(let t=0;t<TR;t++){leds[t].style.opacity=.15+.85*cl(s.level[t]);if(t<5)vleds[t].style.height=cl(s.level[t])*100+'%';
    const i=s.running&&s.pos>=0&&Math.floor(s.step[t]/16)===page?s.step[t]%16:-1;if(lastHead[t]!==i){cells[t][lastHead[t]]?.classList.remove('now');cells[t][i]?.classList.add('now');lastHead[t]=i}}
  $('pos').textContent=s.running?Math.floor(Math.max(0,s.pos)/16)+1+'.'+(Math.floor(Math.max(0,s.pos)/4)%4+1):'–';
  if(sync&&s.bpm>0)$('bpm').value=s.bpm.toFixed(1);
  $('lock').textContent=sync?(s.locked?'zaključano na '+s.bpm.toFixed(1)+' BPM':'čeka clock'):'';
  if(chainOn&&s.chain>=0&&s.chain!==show.c){show.c=s.chain;S.pat=unpack(flash[S.bank+'_'+chain[s.chain]]);drawChain();drawGrid()}}

/* ---------- storage: the plugin keeps it in the project, the page in your private store ---------- */
let db=null,col=null,saveT;const LS={get(k){try{return JSON.parse(localStorage.getItem(k))}catch{return null}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}};
const session=()=>({panel:S.panel,pat:pack(S.pat),bank:S.bank,ptn:S.ptn,name:S.name,user:S.user,sync});
const touch=()=>{clearTimeout(saveT);saveT=setTimeout(()=>{if(!ready)return;if(isPlugin)__JUCE__.backend.emitEvent('session',JSON.stringify({session:session(),flash}));else LS.set('skub.session',session())},250)};
const keep=(id,doc)=>{ if(isPlugin){__JUCE__.backend.emitEvent('presets',JSON.stringify(user));touch();return}
  LS.set('skub.user',user);LS.set('skub.flash',flash);
  if(col)(doc?col.doc(id).set(doc):col.doc(id).delete()).catch(()=>toast('Sačuvano samo u ovom pregledaču, nalog trenutno nije dostupan.'))};
async function cloud(){const c=window.claude;if(!c?.use||isPlugin)return;try{db=await c.use('db');const u=await c.use('user');if(!db||!u)return;const id=await u.id();if(!id)return;const k=db.collection('data/users/'+id);const s=await k.get();
  col=k;const seen=new Set();s.docs.forEach(d=>{const x=d.data();seen.add(d.id);if(x.kind==='preset')user[d.id]=copy(x);else if(x.kind==='flash')flash[d.id.slice(2)]=copy(x.pat)});
  if(!s.metadata?.fromCache)for(const id in user)if(!seen.has(id))col.doc(id).set(user[id]).catch(()=>{});
  drawPatterns();drawPresets()}catch(e){}}

/* ---------- edits ---------- */
let toastT;const toast=m=>{$('toast').textContent=m;$('toast').classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>$('toast').classList.remove('on'),3200)};
const snap=()=>JSON.stringify({panel:S.panel,pat:pack(S.pat),name:S.name,user:S.user});
const mark=()=>{undo.push(snap());if(undo.length>60)undo.shift();redo=[];drawUndo()};
const travel=(a,b)=>{if(!a.length)return;b.push(snap());const x=JSON.parse(a.pop());S.panel=x.panel;S.pat=unpack(x.pat);S.name=x.name;S.user=x.user;pushAll();drawAll();touch()};
const locked=()=>{if(chainOn){toast('Lanac svira. Zaustavi ga da bi uređivao paterne.');return true}};
const setP=(i,v)=>{S.panel[i]=v;cmd(C.PARAM,i,v);touch()};
const setF=(t,i,f,v)=>{S.pat.t[t].s[i][f]=v;cmd(C.FIELD,t,i,f,v)};
const targets=()=>ctl?[...Array(TR).keys()].filter(t=>ctlMask>>t&1):[trk];
function load(x,name,uid=null,keepTempo=false){mark();const bpm=S.panel[26],mono=S.panel[36],es=S.panel[27],pp=S.panel[28];S.panel=basePanel().map((d,i)=>Number.isFinite(x.panel?.[i])?x.panel[i]:d);if(keepTempo||sync)S.panel[26]=bpm;S.panel[36]=mono;S.panel[27]=es;S.panel[28]=pp;S.pat=unpack(x.pat);S.name=name;S.user=uid;chainOn=false;pushAll();drawAll();touch()}

/* random: weighted by what each voice tends to do, so it lands on rhythms more often than on mush */
const pick=a=>a[Math.floor(R()*a.length)],rr=(a,b)=>a+R()*(b-a);
function euclid(k,n,r){return Array.from({length:n},(_,i)=>((i+r)*k)%n<k)}
function randPattern(p){[[pick([3,4,4,5]),0],[pick([6,8,10,12]),0],[2,4],[pick([1,2,3]),pick([2,5,7])],[pick([3,5,6,7]),pick([0,2,3])],null,[pick([2,3,5]),0],[pick([1,2,4]),0]].forEach((d,t)=>{if(!d)return;
  const T=p.t[t],n=t===2?16:pick([16,16,16,t>5?12:15,t>5?7:14]);T.len=n;T.slew=t>5&&R()<.35?rr(.2,.6):1;const hit=t===2?Array.from({length:16},(_,i)=>i%8===4||R()<.09):euclid(d[0],n,d[1]);
  T.s=Array.from({length:ST},(_,i)=>{if(i>=n||!hit[i])return[...DEF];const w=R();return[1,i%4?rr(.45,.85):rr(.75,1),R()<.2?rr(.4,.85):1,R()<.08?rr(.2,.6):0,t>5?R():rr(.5,.95),w<.16?rr(.1,.6):0,t===1?rr(.25,.45):t>5?rr(.45,.85):rr(.42,.7),w>.82?rr(.15,.7):0,(t===4||t===3)&&R()<.45?.5+pick([-12,-7,-5,3,5,7,12])/48:.5]})});p.g=0}
function evolve(p){for(let t=0;t<5;t++){const T=p.t[t];for(let i=0;i<T.len;i++){const s=T.s[i];if(R()<.07)s[0]=s[0]?0:1;if(s[0]&&R()<.3){const f=pick([1,1,4,6,7,5,2]);s[f]=cl(f===2?rr(.5,1):s[f]+rr(-.22,.22));if((f===5||f===7)&&s[f]<.08)s[f]=0;if(f===1)s[1]=Math.max(.3,s[1])}}}}
const randSound=()=>{for(let v=0;v<5;v++){S.panel[v*5+1]=R();S.panel[v*5+2]=v===0?R()*.8:R();S.panel[v*5+4]=R()<.45?1:pick([0,2])}};
function randomize(){if(locked())return;mark();const m=$('rmode').value;if(m==='pat'||m==='all')randPattern(S.pat);if(m==='evo')evolve(S.pat);if(m==='snd'||m==='all')randSound();pushAll();drawAll();touch();LS.set('skub.rmode',m)}

/* ---------- knobs ---------- */
function knob(host,label,get,set,fmt=v=>Math.round(v*100),def=.5,id){let start,base;
  const face=el('div',{className:'face'}),val=el('output'),k=el('div',{className:'knob',tabIndex:0,id:id||'k-'+label},face,el('span',{textContent:label}),val);k.setAttribute('role','slider');k.setAttribute('aria-label',label);k.setAttribute('aria-valuemin',0);k.setAttribute('aria-valuemax',100);
  k.draw=()=>{const v=get();face.style.setProperty('--a',-135+270*(v??0)+'deg');face.style.setProperty('--v',(v??0)*75+'%');val.textContent=v==null?'·':fmt(v);k.setAttribute('aria-valuenow',Math.round((v??0)*100));k.classList.toggle('idle',v==null)};
  const go=v=>{set(cl(v));k.draw()};
  k.onpointerdown=e=>{e.preventDefault();k.focus();k.setPointerCapture(e.pointerId);mark();start=e.clientY-e.clientX;base=get()??def};
  k.onpointermove=e=>{if(start!=null)go(base-(e.clientY-e.clientX-start)/(e.shiftKey?900:180))};k.onpointerup=k.onpointercancel=()=>start=null;
  k.ondblclick=()=>{mark();go(def)};
  k.onkeydown=e=>{const d={ArrowUp:.02,ArrowRight:.02,ArrowDown:-.02,ArrowLeft:-.02,PageUp:.1,PageDown:-.1}[e.key];if(d){e.preventDefault();e.stopPropagation();mark();go((get()??def)+d)}};
  host.append(k);k.draw();return k}

/* ---------- sequencer ---------- */
let res=1;const lanes=$('lanes'),cells=[],cans=[],leds=[],heads=[],lens=[];
for(let t=0;t<TR;t++){const led=el('i',{className:'led'}),len=el('small'),h=el('button',{className:'head',id:'trk'+t},led,el('b',{textContent:NAMES[t]}),len),cv=el('canvas'),row=el('div',{className:'cells'},cv);
  h.onclick=()=>{if(ctl){ctlMask^=1<<t;cmd(C.CTLMASK,ctlMask);drawGrid();return}trk=t;sel=new Set([...sel].slice(0,1));drawGrid();drawInspect()};
  cells[t]=Array.from({length:16},(_,i)=>{const b=el('button',{className:'cell'+(i%8<4?'':' alt')});let y,moved,was;
    b.onpointerdown=e=>{if(e.button)return;y=e.pointerType==='touch'?null:e.clientY;moved=false;was=null};
    b.onpointermove=e=>{if(y==null||!(e.buttons&1))return;if(!moved&&Math.abs(e.clientY-y)>4){if(chainOn)return;moved=true;b.setPointerCapture(e.pointerId);mark();choose(t,i,false);const s=S.pat.t[t].s[i+page*16];was=s[1];setF(t,i+page*16,0,1)}
      if(moved){setF(t,i+page*16,1,cl(was-(e.clientY-y)/90));drawLane(t);drawInspect()}};
    b.onpointerup=()=>y=null;
    b.onclick=e=>{if(moved){moved=false;touch();return}if(locked())return;const n=i+page*16;if(e.shiftKey||picking){choose(t,n%16,true);return}mark();const on=!S.pat.t[t].s[n][0];choose(t,i,false);setF(t,n,0,on?1:0);drawLane(t);drawInspect();touch()};
    row.append(b);return b});
  heads[t]=h;leds[t]=led;lens[t]=len;cans[t]=cv;const m=t<5?el('button',{className:'mute',id:'mute'+t,textContent:'M',title:'Mute',onclick(){mark();const o=S.panel[t*5+3];if(o===1)setP(t*5+3,muted[t]??0);else{muted[t]=o;setP(t*5+3,1)}segs.forEach(s=>s.draw())}}):el('span');if(t<5)m.setAttribute('aria-label','Mute '+NAMES[t]);
  const L=el('div',{className:'lane'+(t===5?' mod1':'')},h,m,row);L.style.setProperty('--c',COL[t]);if(t<5)L.draw=()=>{const x=S.panel[t*5+3]===1;m.setAttribute('aria-pressed',x);L.classList.toggle('muted',x)};lanes.append(L)}
$('ruler').append(...Array.from({length:16},()=>el('span')));
let picking=false;
function choose(t,i,add){const n=i+page*16;if(add&&t===trk){sel.has(n)&&sel.size>1?sel.delete(n):sel.add(n)}else sel=new Set([n]);trk=t;drawGrid();drawInspect()}
const eff=(t,s,f)=>ctl&&ctlMask>>t&1&&ctlVal[f]!=null?ctlVal[f]:s[f];
function curvePath(g,s,t,x,w,h,max){const p=eff(t,s,1),a=eff(t,s,4)*2-1,D=dur(eff(t,s,6)),c=eff(t,s,7),m=eff(t,s,5),N=Math.max(8,Math.ceil(Math.min(D,max)*w/1.5));g.beginPath();g.moveTo(x,h);
  for(let k=0;k<=N;k++){const q=k/N*Math.min(D,max)/D;let v=a<0?1+a-a*q:1-a*q;if(c>.01){let n=2*2**((c-.01)*8.5);if(n<16)n=Math.round(n);else n=16+k%2;if(n*q%1>.55)v=0}v*=p;if(m>.01)v=cl(v-Math.abs(Math.sin(k*12.9898+m*40)*43758.5%1)*m*.7*v);g.lineTo(x+k/N*Math.min(D,max)*w,h-v*(h-5))}
  g.lineTo(x+Math.min(D,max)*w,h);g.closePath()}
function drawLane(t){const cv=cans[t],W=cv.clientWidth,H=cv.clientHeight;if(!W)return;const dpr=res;cv.width=W*dpr;cv.height=H*dpr;const g=cv.getContext('2d');g.scale(dpr,dpr);const T=S.pat.t[t],w=W/16,o=page*16;
  g.fillStyle='#ffffff0d';
  for(let i=0;i<16;i++){const n=i+o,s=T.s[n],b=cells[t][i];b.classList.toggle('out',n>=T.len);b.classList.toggle('sel',!ctl&&t===trk&&sel.has(n));b.setAttribute('aria-pressed',!!s[0]);b.setAttribute('aria-label',`${NAMES[t]}, korak ${n+1}`);
    if(!s[0])continue;let nx=16-i;for(let k=i+1;k<16;k++)if(T.s[k+o][0]){nx=k-i+eff(t,T.s[k+o],3)*.97;break}const d=eff(t,s,3)*.97;
    g.globalAlpha=(n>=T.len?.18:.28)+(n>=T.len?0:.72*eff(t,s,2));g.fillStyle=COL[t];curvePath(g,s,t,(i+d)*w+1.5,w-.2,H-3,Math.max(.05,nx-d));g.fill();g.globalAlpha=1}
  lens[t].textContent=T.len+(T.slew<.999?' ~':'');heads[t].classList.toggle('cur',ctl?!!(ctlMask>>t&1):t===trk)}
const drawGrid=()=>{[...$('ruler').children].forEach((e,i)=>e.textContent=i%4?'':i+1+page*16);for(let t=0;t<TR;t++)drawLane(t);document.querySelectorAll('#pages button').forEach((b,i)=>b.setAttribute('aria-pressed',i===page));drawTrack()};
for(let i=0;i<4;i++)$('pages').append(el('button',{textContent:i*16+1+'–'+(i+1)*16,onclick(){page=i;lastHead=[];document.querySelectorAll('.now').forEach(e=>e.classList.remove('now'));sel=new Set([i*16+[...sel][0]%16]);drawGrid();drawInspect()}}));

/* ---------- step inspector / CTL ALL ---------- */
const INS=[[1,'Poke'],[4,'Tilt'],[6,'Gate'],[2,'Prob'],[3,'Time'],[5,'Melt'],[7,'Chop'],[8,'Note']],first=()=>S.pat.t[trk].s[[...sel][0]];
const semi=v=>Math.round(v*48)-24,FMT={8:v=>(semi(v)>0?'+':'')+semi(v),4:v=>v<.48?'uspon '+Math.round((1-2*v)*100):v>.52?'pad '+Math.round((2*v-1)*100):'ravno',6:v=>dur(v).toFixed(2)+' kor.',7:v=>v<=.01?'off':'×'+Math.round(2*2**((v-.01)*8.5)),2:v=>Math.round(v*100)+'%',5:v=>v<=.01?'off':Math.round(v*100)};
const ik=INS.map(([f,n])=>knob($('ins'),n,()=>ctl?ctlVal[f]:first()[f],v=>{if(ctl){ctlVal[f]=v;cmd(C.CTL,f,v);for(let t=0;t<TR;t++)drawLane(t);drawBig();return}
  if(locked())return;for(const i of sel){setF(trk,i,f,v);if(!S.pat.t[trk].s[i][0])setF(trk,i,0,1)}drawLane(trk);drawBig();touch()},FMT[f],DEF[f],'s-'+n));
function drawBig(){const c=$('big'),W=c.clientWidth,H=c.clientHeight;if(!W)return;const d=res;c.width=W*d;c.height=H*d;const g=c.getContext('2d');g.scale(d,d);const s=[...first()];if(ctl)ctlVal.forEach((v,f)=>{if(v!=null)s[f]=v});const D=Math.max(1,Math.ceil(dur(s[6])+s[3]*.97)),w=W/D;
  g.strokeStyle='#ffffff26';for(let i=1;i<D;i++){g.beginPath();g.moveTo(i*w,0);g.lineTo(i*w,H);g.stroke()}g.fillStyle=ctl?'#fff':COL[trk];g.globalAlpha=.3+.7*s[2];const keepC=ctl;ctl=null;curvePath(g,s,trk,s[3]*.97*w,w,H-2,9);ctl=keepC;g.fill()}
let nm='';
function noteMode(force){const k=$('kmode').value+'_'+trk;if(k!==nm||force){nm=k;cmd(C.NOTEMODE,+$('kmode').value,trk)}}
function drawInspect(){noteMode();$('ins').style.setProperty('--c',ctl?'#fff':COL[trk]);ik.forEach(k=>k.draw());drawBig();$('what').textContent=ctl?'Svi koraci, označene trake':NAMES[trk]+', '+(sel.size>1?sel.size+' koraka':'korak '+([...sel][0]+1));$('ctl').setAttribute('aria-pressed',!!ctl);$('ctlbox').hidden=!ctl;$('pickb').hidden=!!ctl}
$('ctl').onclick=()=>{ctl=ctl?null:1;cmd(C.CTLON,ctl?1:0);drawGrid();drawInspect()};
$('ctlrst').onclick=()=>{ctlVal.fill(null);cmd(C.CTLRST);drawGrid();drawInspect()};
$('ctlcmt').onclick=()=>{if(locked())return;mark();for(const t of targets())S.pat.t[t].s.forEach((s,i)=>{if(i<S.pat.t[t].len)ctlVal.forEach((v,f)=>{if(v!=null)s[f]=v})});ctlVal.fill(null);cmd(C.CTLRST);sendPat(8,S.pat);drawGrid();drawInspect();touch();toast('Upisano u patern.')};
$('pickb').onclick=()=>{picking=!picking;$('pickb').setAttribute('aria-pressed',picking);toast(picking?'Klik sada bira više koraka na istoj traci.':'Klik opet pali i gasi korake.')};
$('allb').onclick=()=>{const T=S.pat.t[trk],a=T.s.flatMap((s,i)=>s[0]&&i<T.len?[i]:[]);if(a.length){sel=new Set(a);drawGrid();drawInspect()}else toast('Na ovoj traci nema aktivnih koraka.')};

/* ---------- track + pattern tools ---------- */
function drawTrack(){const T=S.pat.t[targets()[0]??trk];$('len').value=T.len;$('slew').value=T.slew;$('glb').value=S.pat.g||'';$('tname').textContent=ctl?'Trake':NAMES[trk]}
$('len').onchange=e=>{if(locked())return;mark();const v=Math.round(num(e.target.value,16,1,64));for(const t of targets()){S.pat.t[t].len=v;cmd(C.LEN,t,v)}drawGrid();touch()};
$('slew').onpointerdown=()=>mark();$('slew').oninput=e=>{for(const t of targets()){S.pat.t[t].slew=+e.target.value;cmd(C.SLEW,t,+e.target.value);drawLane(t)}touch()};
$('glb').onchange=e=>{if(locked())return;mark();const v=Math.round(num(e.target.value||0,0,0,64));S.pat.g=v<2?0:v;cmd(C.GLB,S.pat.g);drawTrack();touch()};
$('clear').onclick=()=>{if(locked())return;mark();for(const t of targets())S.pat.t[t].s=newPat().t[0].s;sendPat(8,S.pat);drawGrid();drawInspect();touch()};
$('cpt').onclick=()=>{clip={k:'traka',d:copy(S.pat.t[trk].s)};drawClip()};$('cps').onclick=()=>{clip={k:'korak',d:[...first()]};drawClip()};$('cpp').onclick=()=>{clip={k:'patern',d:pack(S.pat)};drawClip()};
const drawClip=()=>{$('paste').disabled=!clip;$('paste').textContent=clip?'Zalijepi: '+clip.k:'Zalijepi'};
$('paste').onclick=()=>{if(!clip||locked())return;mark();if(clip.k==='traka')S.pat.t[trk].s=copy(clip.d);else if(clip.k==='korak')for(const i of sel)S.pat.t[trk].s[i]=[...clip.d];else S.pat=unpack(clip.d);sendPat(8,S.pat);drawGrid();drawInspect();touch()};
for(let i=0;i<16;i++)$('bank').append(el('option',{value:i,textContent:'Banka '+(i+1)}));
$('bank').onchange=e=>{S.bank=+e.target.value;loadPtn(S.ptn)};
function loadPtn(i){mark();chainOn=false;show.c=-1;S.ptn=i;S.pat=unpack(flash[S.bank+'_'+i]);cmd(C.CHAINLEN,0);sendPat(8,S.pat);drawPatterns();drawChain();drawGrid();drawInspect();touch()}
for(let i=0;i<8;i++)$('ptns').append(el('button',{textContent:i+1,id:'ptn'+i,onclick(){if(chainEdit){if(chain.length<32)chain.push(i);drawChain();return}if(storeArm){flash[S.bank+'_'+i]=pack(S.pat);storeArm=false;keep('f_'+S.bank+'_'+i,{kind:'flash',pat:flash[S.bank+'_'+i]});drawPatterns();toast(`Upisano: banka ${S.bank+1}, patern ${i+1}.`);return}loadPtn(i)}}));
const drawPatterns=()=>{$('bank').value=S.bank;for(let i=0;i<8;i++){const b=$('ptn'+i),c=flash[S.bank+'_'+i];b.setAttribute('aria-pressed',i===S.ptn&&!chainOn);b.classList.toggle('full',!!c&&c.t.some(t=>Object.values(t.s).some(s=>s[0])));b.classList.toggle('arm',storeArm||chainEdit)}$('store').setAttribute('aria-pressed',storeArm)};
$('store').onclick=()=>{storeArm=!storeArm;chainEdit=false;drawPatterns();drawChain();if(storeArm)toast('Izaberi mjesto 1–8 za upis.')};
$('chain').onclick=()=>{if(chainOn){chainOn=false;show.c=-1;loadPtn(S.ptn);return}if(!chainEdit){chainEdit=true;storeArm=false;chain=[];toast('Klikni paterne redom, pa pokreni lanac.')}else{chainEdit=false;if(chain.length){chainOn=true;show.c=-1;pushChain()}}drawPatterns();drawChain()};
const drawChain=()=>{$('chain').textContent=chainOn?'Zaustavi lanac':chainEdit?(chain.length?'Pokreni lanac':'Otkaži'):'Lanac';$('chain').setAttribute('aria-pressed',chainOn||chainEdit);$('chainv').replaceChildren(...(chainOn||chainEdit?chain.map((c,i)=>el('span',{textContent:c+1,className:chainOn&&i===show.c?'on':''})):[]))};

/* ---------- voices ---------- */
const vleds=[],vk=[],segs=[],patches=[];
const seg=(id,opts,p)=>{const d=el('div',{className:'seg',id});opts.forEach((o,i)=>d.append(el('button',{textContent:o,onclick(){mark();setP(p,i);segs.forEach(s=>s.draw())}})));d.draw=()=>[...d.children].forEach((b,i)=>b.setAttribute('aria-pressed',S.panel[p]===i));segs.push(d);return d};document.querySelectorAll('.lane').forEach(l=>l.draw&&segs.push(l));
const SRC=['interno','EXT','Voice 1','Voice 2','Voice 3','Voice 4','Voice 5'];
const patchSel=(d,l)=>{const s=el('select',{id:'patch'+d,onchange(){mark();setP(29+d,+s.value)}});SRC.forEach((n,i)=>s.append(el('option',{value:i,textContent:n})));patches.push([s,29+d]);return el('label',{className:'pt'},l,s)};
for(let v=0;v<5;v++){const led=el('i'),r=el('input',{type:'range',min:0,max:1,step:.005,id:'vol'+v});r.setAttribute('aria-label','Jačina '+NAMES[v]);r.onpointerdown=()=>mark();r.oninput=()=>setP(v*5,+r.value);vleds.push(led);const ks=el('div',{className:'two'}),b=el('button',{className:'hit',textContent:NAMES[v],title:'Udari glas',id:'hit'+v,async onclick(){await audio();cmd(C.NOTE,v,.9,1.5)}});
  const V=el('section',{className:'voice'},b,el('small',{textContent:HINT[v]}),el('div',{className:'strip'},el('div',{className:'fader'},el('div',{className:'meter'},led),r),ks),el('div',{className:'sw'},seg('out'+v,['A','–','B'],v*5+3),seg('mod'+v,['X','–','Y'],v*5+4)),patchSel(v,'Poke iz'));V.style.setProperty('--c',COL[v]);$('voices').append(V);
  KN[v].forEach((n,i)=>vk.push(knob(ks,n,()=>S.panel[v*5+1+i],x=>setP(v*5+1+i,x),undefined,.5,'v'+v+n)));vk.push({draw:()=>r.value=S.panel[v*5]})}
$('voices').append(el('section',{className:'voice mst'},el('div',{id:'master'}),el('div',{id:'routes'})));
$('routes').append(patchSel(5,'MOD X iz'),patchSel(6,'MOD Y iz'));
vk.push(knob($('master'),'Vol',()=>S.panel[25],v=>setP(25,v),undefined,.7));
$('routes').append(el('label',{className:'pt'},'EXT izlaz',(()=>{const s=el('select',{id:'exts',onchange(){setP(27,+s.value?1:0);if(+s.value)setP(28,+s.value)}});[['0','CV'],['4','4 PPQN'],['1','1 PPQN']].forEach(([v,t])=>s.append(el('option',{value:v,textContent:t})));patches.push([s,-1]);return s})()),el('label',{className:'pt'},'Slušanje',(()=>{const s=el('select',{id:'mono',onchange(){setP(36,+s.value)}});s.append(el('option',{value:1,textContent:'mono'}),el('option',{value:0,textContent:'stereo A/B'}));patches.push([s,36]);return s})()));
const drawVoices=()=>{vk.forEach(k=>k.draw());segs.forEach(s=>s.draw());patches.forEach(([s,p])=>s.value=p<0?(S.panel[27]?S.panel[28]:0):S.panel[p])};

/* ---------- transport + DAW sync ---------- */
const drawRun=()=>{$('run').textContent=running?'Pauza':'Pusti';$('run').setAttribute('aria-pressed',running)};
$('run').onclick=async()=>{await audio();if(sync===2||sync===1&&!running){toast('Transport vodi spoljni clock. Pusti ga tamo ili izaberi Interni.');return}cmd(C.RUN,running?0:1)};
$('reset').onclick=()=>cmd(C.RESET);
const setBpm=v=>{v=num(v,120,10,500);setP(26,v);$('bpm').value=v};
$('bpm').onchange=e=>setBpm(e.target.value);let taps=[];
$('tap').onclick=()=>{const n=performance.now();if(n-taps.at(-1)>2000)taps=[];taps.push(n);taps=taps.slice(-6);if(taps.length>2)setBpm(Math.round(600000*(taps.length-1)/(n-taps[0]))/10)};
let midi=null;
if(isPlugin)$('sync').replaceChildren(el('option',{value:2,textContent:'DAW'}),el('option',{value:0,textContent:'Interni'}));
$('sync').onchange=async e=>{const v=+e.target.value;if(v===1){if(!await connect()){e.target.value=0;setSync(0);$('synchelp').hidden=false;$('synchelp').textContent='Ovaj prozor ne dozvoljava MIDI. Preuzmi SKUB.html iz projekta i otvori ga u Chrome-u ili Edge-u, ili koristi plugin.';return}}setSync(v)};
function setSync(v){sync=v;cmd(C.SYNC,v);$('bpm').disabled=$('tap').disabled=!!v;$('lock').textContent='';if(!v){$('bpm').value=S.panel[26];cmd(C.RUN,0)}touch()}
async function connect(){await audio();if(midi)return true;try{midi=await navigator.requestMIDIAccess()}catch{return false}midi.onstatechange=wire;wire();$('midib').hidden=true;$('midiin').hidden=false;return true}
$('midib').onclick=async()=>{if(!await connect())toast('Ovaj prozor ne dozvoljava MIDI. Otvori SKUB.html iz projekta u Chrome-u, ili uključi PC tastere.')};
function wire(){const s=$('midiin'),was=s.value,ins=[...midi.inputs.values()];s.replaceChildren(el('option',{value:'',textContent:ins.length?'Svi MIDI ulazi':'Nema MIDI ulaza'}),...ins.map(i=>el('option',{value:i.id,textContent:i.name})));s.value=ins.some(i=>i.id===was)?was:'';ins.forEach(i=>i.onmidimessage=e=>{if(!s.value||s.value===i.id)onMidi(e)})}
let off=null,lastT=0;
function onMidi(e){const [a,b,c]=e.data;if(a===0xF8&&sync===1){const t=e.timeStamp/1000,o=ctx.currentTime-performance.now()/1000;off=off==null||Math.abs(o-off)>.05?o:off+(o-off)*.03;const gap=t-lastT;lastT=t;node?.port.postMessage({tick:t+off,steps:1/6,gap:gap>0&&gap<2?gap:0})}else if(a===0xFA)cmd(C.MSTART);else if(a===0xFC)cmd(C.MSTOP);else if(a===0xFB)cmd(C.MCONT);else if(a===0xF2)cmd(C.MPOS,b|c<<7);else if((a&0xF0)===0x90||(a&0xF0)===0x80)note(b,(a&0xF0)===0x90?c/127:0,a&15,e.timeStamp);else if((a&0xF0)===0xC0&&!chainOn){S.bank=b>>3;loadPtn(b&7)}}
window.skubMidi=onMidi;
/* ---------- playing and recording from a keyboard ---------- */
let rec=false,pc=false,oct=0,late=[];const held=new Map(),down=new Map();
const target=(n,ch)=>{const m=+$('kmode').value;return m===2?(n>=36&&n<44?{t:n-36,s:0}:null):m===3?(ch<5?{t:ch,s:n-60}:null):{t:trk,s:n-60}};
const nowPos=ts=>{if(!status?.running)return null;const lag=(ctx?.outputLatency||0)+(ctx?.baseLatency||0);return status.pos+((ts-status.at)/1000-lag)*status.bpm/15};
const gateOf=d=>cl(Math.log2(Math.max(.05,d)/.05)/7.3219);
function note(n,v,ch=0,ts=performance.now()){cmd(C.MIDI,n,v,ch);if(rec)record(n,v,ch,nowPos(ts))}
function write(t,i,v,s){const S0=S.pat.t[t].s[i];if(!S0[0])DEF.forEach((d,f)=>f&&setF(t,i,f,d));setF(t,i,1,.35+.65*v);setF(t,i,8,cl(.5+Math.max(-24,Math.min(24,s))/48));setF(t,i,0,1)}
function record(n,v,ch,pos){const k=n+'_'+ch;
  if(v>0){const g=target(n,ch);if(!g||chainOn)return;mark();const T=S.pat.t[g.t];
    if(pos!=null){const r=Math.max(0,Math.round(pos)),i=(S.pat.g?r%S.pat.g:r)%T.len,wait=Math.max(0,r-pos+.3)*15000/status.bpm; // written just after the step has passed, so it does not sound twice
      const h={...g,i,pos,g:null,ok:false};held.set(k,h);setTimeout(()=>{write(g.t,i,v,g.s);h.ok=true;if(h.g!=null)setF(g.t,i,6,h.g);if(Math.floor(i/16)===page)drawLane(g.t);if(g.t===trk&&sel.has(i))drawInspect();touch()},wait)}
    else{const i=[...sel][0];write(g.t,i,v,g.s);held.set(k,{...g,i,step:true});drawLane(g.t);drawInspect();touch()}}
  else{const h=held.get(k);if(!h)return;held.delete(k);if(h.step){if(!held.size)advance(1);return}if(pos!=null){h.g=gateOf(pos-h.pos);if(h.ok){setF(h.t,h.i,6,h.g);if(Math.floor(h.i/16)===page)drawLane(h.t);touch()}}}}
function advance(d){const L=S.pat.t[trk].len,i=(([...sel][0]+d)%L+L)%L;sel=new Set([i]);page=Math.floor(i/16);drawGrid();drawInspect()}
$('rec').onclick=async()=>{await audio();if(chainOn){locked();return}rec=!rec;held.clear();$('rec').setAttribute('aria-pressed',rec);if(rec&&ctl)$('ctl').click();if(rec)toast(running?'Sviraj, note se upisuju u ritmu.':'Svaka nota ide u izabrani korak, pa dalje. Strelica desno je pauza.')};
$('kmode').onchange=()=>{noteMode();LS.set('skub.kmode',$('kmode').value)};
$('pck').onclick=async()=>{await audio();pc=!pc;$('pck').setAttribute('aria-pressed',pc);if(pc)toast('A do L su bijele dirke, W E T Y U O crne. Z i X mijenjaju oktavu.')};
const KEYS='awsedftgyhujkol',relAll=()=>{down.forEach(n=>note(n,0));down.clear()};addEventListener('blur',relAll);
function pcKey(e,on){const k=e.key.toLowerCase();if(on&&!e.repeat&&(k==='z'||k==='x')){oct=Math.max(-2,Math.min(2,oct+(k==='x'?1:-1)));toast('Oktava '+(oct>0?'+':'')+oct);return true}
  const j=KEYS.indexOf(k);if(j<0||k.length>1)return false;if(on&&!e.repeat&&!down.has(k)){const n=$('kmode').value==='2'?36+j:60+j+12*oct;down.set(k,n);note(n,.8)}if(!on&&down.has(k)){note(down.get(k),0);down.delete(k)}return true}
$('rnd').onclick=async()=>{randomize()};$('undo').onclick=()=>{travel(undo,redo);drawUndo()};$('redo').onclick=()=>{travel(redo,undo);drawUndo()};const drawUndo=()=>{$('undo').disabled=!undo.length;$('redo').disabled=!redo.length};

/* ---------- presets ---------- */
let tab='f',del=false,upage=0;const SLOTS=200;
const bySlot=()=>{const m=new Map(),loose=[];for(const [id,p] of Object.entries(user).sort((a,b)=>a[0]<b[0]?-1:1)){const n=p.slot|0;n>=1&&n<=SLOTS&&!m.has(n)?m.set(n,id):loose.push(id)}
  for(const id of loose){const n=freeSlot(m);if(!n)break;m.set(n,id);user[id].slot=n}return m};
const freeSlot=(m,from=1)=>{for(let n=from;n<=SLOTS;n++)if(!m.has(n))return n;return 0};const n3=n=>String(n).padStart(3,'0');
const list=()=>[...FACTORY.map((f,i)=>({f:1,n:f.n,c:f.c,i})),...[...bySlot()].sort((a,b)=>a[0]-b[0]).map(([slot,id])=>({n:user[id].name,id,slot}))];
const isCur=x=>x.f?!S.user&&S.name===x.n:S.user===x.id;
const loadItem=x=>{del=false;x.f?load(fromFactory(FACTORY[x.i]),x.n):load(user[x.id],user[x.id].name,x.id);drawPresets()};
const hop=d=>{const l=list(),i=l.findIndex(isCur);loadItem(l[(i+d+l.length)%l.length])};
$('prev').onclick=()=>hop(-1);$('next').onclick=()=>hop(1);
$('pname').onclick=()=>{$('presets').hidden=!$('presets').hidden;$('pname').setAttribute('aria-expanded',!$('presets').hidden);drawPresets()};
function drawPresets(){$('pname').textContent=(S.name||'Bez imena')+(S.user?' (user)':'');$('tf').setAttribute('aria-pressed',tab==='f');$('tu').setAttribute('aria-pressed',tab==='u');
  const m=bySlot();$('tu').textContent=`User (${m.size}/${SLOTS})`;$('upages').hidden=tab!=='u';for(const [i,b] of [...$('upages').children].entries())b.setAttribute('aria-pressed',i===upage);
  for(const i of ['over','ren','del'])$(i).disabled=!S.user;$('del').textContent=del?'Sigurno?':'Obriši';
  if(tab==='f'){$('plist').replaceChildren(...list().filter(x=>x.f).map(x=>{const b=el('button',{className:'pi',onclick(){loadItem(x)}},el('b',{textContent:x.n}),el('small',{textContent:x.c}));b.setAttribute('aria-pressed',isCur(x));return b}));return}
  $('plist').replaceChildren(...Array.from({length:50},(_,k)=>{const n=upage*50+k+1,id=m.get(n),b=el('button',{className:'pi slot'+(id?'':' empty'),onclick(){id?loadItem({id}):save($('newname').value.trim()||'User '+n3(n),null,n)}},el('small',{textContent:n3(n)}),el('b',{textContent:id?user[id].name:'prazno'}));
    if(!id)b.title='Sačuvaj trenutni zvuk ovdje';b.setAttribute('aria-pressed',!!id&&S.user===id);return b}))}
for(let i=0;i<4;i++)$('upages').append(el('button',{textContent:n3(i*50+1)+'–'+n3(i*50+50),onclick(){upage=i;drawPresets()}}));
$('tf').onclick=()=>{tab='f';drawPresets()};$('tu').onclick=()=>{tab='u';drawPresets()};
function save(name,id,slot){const m=bySlot();slot=id?user[id].slot:slot||freeSlot(m);if(!slot){toast('Svih 200 mjesta je puno. Obriši ili prepiši neki preset.');return}
  name=name.slice(0,40);id=id||'p_'+Date.now().toString(36)+Math.floor(R()*1e4).toString(36);user[id]={kind:'preset',name,slot,panel:[...S.panel],pat:pack(S.pat)};S.name=name;S.user=id;tab='u';upage=Math.floor((slot-1)/50);del=false;$('newname').value='';keep(id,user[id]);drawPresets();touch();toast('Sačuvano na '+n3(slot)+': '+name)}
$('saveform').onsubmit=e=>{e.preventDefault();const n=$('newname').value.trim();if(!n){$('newname').focus();toast('Upiši ime, ili klikni prazno mjesto u User listi.');return}save(n)};
$('over').onclick=()=>S.user&&save(user[S.user].name,S.user);
$('del').onclick=()=>{if(!S.user)return;if(!del){del=true;drawPresets();return}const id=S.user;delete user[id];S.user=null;del=false;keep(id,null);drawPresets();touch()};
$('ren').onclick=()=>{const n=$('newname').value.trim().slice(0,40);if(!S.user||!n){toast('Upiši novo ime u polje, pa klikni Preimenuj.');return}user[S.user].name=S.name=n;keep(S.user,user[S.user]);$('newname').value='';drawPresets()};
const exportText=()=>JSON.stringify({skub:1,presets:Object.values(user).length?Object.values(user):[{kind:'preset',name:S.name||'SKUB',panel:S.panel,pat:pack(S.pat)}]});
$('exp').onclick=async()=>{const data=exportText();try{const d=await window.claude?.use?.('downloads');if(d){await d.save({filename:'SKUB preseti.json',data});return}}catch{return}
  if(window.claude||isPlugin){try{await navigator.clipboard.writeText(data);toast('JSON je kopiran.')}catch{toast('Izvoz ovdje nije dostupan.')}return}
  const a=el('a',{href:URL.createObjectURL(new Blob([data],{type:'application/json'})),download:'SKUB preseti.json'});a.click()};
$('imp').onchange=async e=>{try{const j=JSON.parse(await e.target.files[0].text());let n=0;for(const p of j.presets)if(freeSlot(bySlot())&&p&&typeof p.name==='string'&&Array.isArray(p.panel)&&p.pat){const id='p_'+Date.now().toString(36)+'_'+n++;const m=bySlot(),want=p.slot|0;user[id]={kind:'preset',name:p.name.slice(0,40),slot:want>=1&&want<=SLOTS&&!m.has(want)?want:freeSlot(m),panel:basePanel().map((d,i)=>Number.isFinite(p.panel[i])?p.panel[i]:d),pat:pack(unpack(p.pat))};keep(id,user[id])}tab='u';drawPresets();toast('Uvezeno: '+n)}catch{toast('Ovo nije SKUB fajl sa presetima.')}e.target.value=''};

/* ---------- keys, boot ---------- */
addEventListener('keydown',e=>{if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)&&e.target.type!=='range')return;const k=e.key.toLowerCase();
  if((e.ctrlKey||e.metaKey)&&k==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click();return}if(e.ctrlKey||e.metaKey||e.altKey)return;if(pc&&pcKey(e,true)){e.preventDefault();return}if(rec&&!running&&(k==='arrowright'||k==='arrowleft')){e.preventDefault();advance(k==='arrowright'?1:-1);return}
  if(e.code==='Space'){e.preventDefault();$('run').click()}else if(k==='r')$('rnd').click();else if(k==='c')$('ctl').click();else if(k==='escape'){if(!$('presets').hidden)$('pname').click()}
  else if(k>='1'&&k<='8')heads[k-1].click()});
addEventListener('keyup',e=>{if(pc)pcKey(e,false);if(e.code==='Space'&&e.target.tagName==='BUTTON')e.preventDefault()});
function drawAll(){$('bpm').value=S.panel[26];drawVoices();drawGrid();drawInspect();drawPatterns();drawChain();drawPresets();drawClip();drawUndo()}
FACTORY.slice(0,8).forEach((f,i)=>flash['0_'+i]=fromFactory(f).pat);
function boot(ses){if(ses?.panel){S.panel=basePanel().map((d,i)=>Number.isFinite(ses.panel[i])?ses.panel[i]:d);S.pat=unpack(ses.pat);S.bank=num(ses.bank,0,0,15)|0;S.ptn=num(ses.ptn,0,0,7)|0;S.name=String(ses.name||'');S.user=ses.user||null}
  else{const x=fromFactory(FACTORY[0]);S.panel=x.panel;S.pat=unpack(x.pat);S.name=FACTORY[0].n}ready=true;drawAll()}
const fit=()=>{const v=$('view'),k=Math.max(.6,Math.min(v.offsetWidth/1520,v.offsetHeight/840)); // below 60% the text is unreadable, so a small window scrolls instead
  $('rack').style.transform=`scale(${k})`;$('fit').style.width=Math.floor(1520*k)+'px';$('fit').style.height=Math.floor(840*k)+'px';res=Math.min(3,k*(devicePixelRatio||1));for(let t=0;t<TR;t++)drawLane(t);drawBig()};
new ResizeObserver(fit).observe($('view'));
if(isPlugin){const B=__JUCE__.backend;sync=2;$('sync').value=2;B.addEventListener('status',show);$('midib').hidden=true;B.addEventListener('midi',a=>a.forEach(m=>rec&&record(m[0],m[1],m[2],status?.running?m[3]:null)));B.addEventListener('params',a=>{a.forEach((v,i)=>{if(i<26)S.panel[i]=v});drawVoices()});
  B.addEventListener('boot',b=>{let s={};try{user=JSON.parse(b.presets||'{}')||{}}catch{}try{s=JSON.parse(b.session||'{}')}catch{}if(s.flash)flash=s.flash;boot(s.session);if(b.standalone)$('sync').options[0].textContent='MIDI clock';sync=s.session?(s.session.sync===0?0:2):b.standalone?0:2;$('sync').value=sync;$('bpm').disabled=!!sync;if(!s.session)pushAll();cmd(C.SYNC,sync)});B.emitEvent('hello',{})}
else{user=LS.get('skub.user')||{};Object.assign(flash,LS.get('skub.flash')||{});$('rmode').value=LS.get('skub.rmode')||'pat';$('kmode').value=LS.get('skub.kmode')||'1';boot(LS.get('skub.session'));cloud()}
if(/\btest\b/.test(location.hash))window.SK={S,C,cmd,flat,pack,unpack,fromFactory,FACTORY,get st(){return status},user,flash,get node(){return node}};
}
