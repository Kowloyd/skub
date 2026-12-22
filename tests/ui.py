# Drives the built page in Chrome, with real audio running. usage: python3 tests/ui.py dist/SKUB.html
import sys,os,json
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    pg=b.new_page(viewport={'width':1280,'height':1000});err=[]
    pg.on('pageerror',lambda e:err.append(str(e)));pg.route('**googleapis**',lambda r:r.abort())
    pg.goto('file://'+os.path.abspath(sys.argv[1])+'#test');pg.wait_for_timeout(300);print('load errors',err)
    pg.click('#run');pg.wait_for_timeout(1500);print('status',pg.evaluate('JSON.stringify(SK.st)'),'node',pg.evaluate('SK.node?.constructor.name'))
    pg.screenshot(path='/tmp/a.png',full_page=True)
    pg.click('#mute0');print('mute',pg.evaluate('SK.S.panel[3]'));pg.click('#mute0');print('unmute',pg.evaluate('SK.S.panel[3]'))
    before=pg.evaluate('JSON.stringify(SK.pack(SK.S.pat))')
    for m in('pat','evo','snd','all'):
        pg.select_option('#rmode',m);pg.click('#rnd')
    for _ in range(4):pg.click('#undo')
    print('undo restores',before==pg.evaluate('JSON.stringify(SK.pack(SK.S.pat))'))
    lv=pg.evaluate('''async()=>{const w=Uint8Array.from(atob(document.getElementById('wasm').textContent.trim()),c=>c.charCodeAt(0));const r=[];for(const f of SK.FACTORY){const x=(await WebAssembly.instantiate(w)).instance.exports;x.init(48000);const q=SK.fromFactory(f);q.panel.forEach((v,i)=>i<37&&x.cmd(0,i,v,0,0));const a=SK.flat(SK.unpack(q.pat));new Float32Array(x.memory.buffer,x.pat(8),a.length).set(a);x.cmd(5,1,0,0,0);let s=0,p=0,clip=0;const v=[0,0,0,0,0];for(let b=0;b<2600;b++){x.process(128);const o=new Float32Array(x.memory.buffer,x.out(),4096);for(let i=0;i<128;i++){s+=o[i]**2;p=Math.max(p,Math.abs(o[i]));clip+=Math.abs(o[i])>=1;for(let k=0;k<5;k++)v[k]+=o[(k+2)*512+i]**2}}r.push(f.n+' rms '+Math.sqrt(s/332800).toFixed(3)+' peak '+p.toFixed(2)+' clipped '+clip+' voices '+v.map(z=>Math.sqrt(z/332800).toFixed(2)))}return r}''');print('\n'.join(lv))
    pg.click('#pname');pg.fill('#newname','<b>Moj</b> test');pg.click('#saveform button');pg.click('#tf');pg.click('.pi >> nth=3');pg.click('#tu');print('slots',pg.evaluate('document.querySelectorAll(".slot").length'),pg.inner_text('#tu'));pg.click('.pi >> nth=0');print('user preset',pg.inner_text('#pname'))
    pg.click('#upages button >> nth=3');pg.click('.pi >> nth=49');print('slot 200',pg.inner_text('.pi >> nth=49'),pg.inner_text('#tu'));pg.screenshot(path='/tmp/u.png');pg.click('#del');pg.click('#del');print('deleted',pg.inner_text('#tu'));pg.click('#upages button >> nth=0');pg.click('.pi >> nth=0')
    pg.click('#tf');pg.screenshot(path='/tmp/b.png');pg.click('#pname')
    pg.click('.lane:nth-child(4) .cell >> nth=2');print('cell',pg.evaluate('SK.S.pat.t[3].s[2][0]'))
    pg.click('#ctl');pg.focus('#s-Prob');[pg.keyboard.press('PageDown') for _ in range(12)];pg.wait_for_timeout(900);print('prob 0 levels',pg.evaluate('SK.st.level.slice(0,5).map(x=>+x.toFixed(3))'));pg.click('#ctlrst');pg.click('#ctl')
    pg.click('#store');pg.click('#ptn7');pg.click('#chain');pg.click('#ptn0');pg.click('#ptn7');pg.click('#chain');pg.wait_for_timeout(2600);print('chain at',pg.evaluate('SK.st.chain'));pg.click('#chain')
    # simulated DAW: 24 PPQN clock at 137 BPM
    pg.evaluate('''async()=>{const s=document.getElementById('sync');navigator.requestMIDIAccess=async()=>({inputs:new Map(),onstatechange:null});s.value=1;s.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,100));
      const send=d=>skubMidi({data:d,timeStamp:performance.now()});send([0xFA]);const t0=performance.now(),g=60000/137/24;let n=0;await new Promise(r=>{const id=setInterval(()=>{while(performance.now()-t0>=n*g){skubMidi({data:[0xF8],timeStamp:t0+n*g});n++}if(n>24*8){clearInterval(id);r()}},2)});window.exp=(performance.now()-t0)/60000*137*4;window.got=SK.st}''')
    print('midi clock: bpm',pg.evaluate('got.bpm'),'pos',pg.evaluate('got.pos'),'expected about',pg.evaluate('exp'),pg.inner_text('#lock'))
    pg.select_option('#sync','0')if False else pg.evaluate("document.getElementById('sync').value=0,document.getElementById('sync').dispatchEvent(new Event('change'))");pg.wait_for_timeout(200)
    pg.click('#trk4');pg.click('#clear');pg.click('.lane:nth-child(5) .cell >> nth=0');pg.click('#rec');pg.click('#pck')
    for k in 'adg':pg.keyboard.down(k);pg.wait_for_timeout(60);pg.keyboard.up(k)
    pg.keyboard.press('ArrowRight');pg.keyboard.press('k')
    print('step rec',pg.evaluate('SK.S.pat.t[4].s.slice(0,6).map(s=>[s[0],Math.round(s[8]*48)-24])'))
    pg.click('#clear');pg.click('#reset');pg.click('#run');pg.wait_for_timeout(900)
    pg.evaluate('''async()=>{window.want=[];for(let n=0;n<4;n++){const p0=SK.st.pos+(performance.now()-SK.st.at)/1000*SK.st.bpm/15;const goal=Math.ceil(p0/4+.3)*4;await new Promise(r=>setTimeout(r,(goal-p0)*15000/SK.st.bpm));skubMidi({data:[0x90,60+n,100],timeStamp:performance.now()});want.push(goal%16);await new Promise(r=>setTimeout(r,120));skubMidi({data:[0x80,60+n,0],timeStamp:performance.now()})}await new Promise(r=>setTimeout(r,300))}''')
    print('live rec wanted',pg.evaluate('want'),'got',pg.evaluate('SK.S.pat.t[4].s.flatMap((s,i)=>s[0]?[[i,Math.round(s[8]*48)-24,+s[6].toFixed(2)]]:[])'));pg.screenshot(path='/tmp/r.png');pg.click('#rec');pg.click('#run')
    pg.reload();pg.wait_for_timeout(300);print('after reload',pg.inner_text('#pname'))
    for w,h in((1366,650),(1440,790),(1920,970),(720,900)):
        pg.set_viewport_size({'width':w,'height':h});pg.wait_for_timeout(200);print(w,h,'page scrolls',pg.evaluate('[view.scrollWidth-view.clientWidth,view.scrollHeight-view.clientHeight]'),'clipped',pg.evaluate('''[...rack.querySelectorAll('button,select,b,small,label,.voice,#edit,.bar,#seq')].filter(e=>{const r=e.getBoundingClientRect(),q=rack.getBoundingClientRect();return r.width&&(r.right>q.right+1||r.bottom>q.bottom+1||e.scrollWidth>e.clientWidth+3&&getComputedStyle(e).display!='inline')}).map(e=>e.id||e.className||e.textContent)'''));pg.screenshot(path=f'/tmp/w{w}.png')
    print('errors',err);b.close()
